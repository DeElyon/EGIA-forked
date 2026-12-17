import 'server-only'
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { db } from '@/lib/db'
import { platformBillPurchase } from '@/lib/db/schema'
import { decryptVtuPayload, encryptVtuResult } from '@/lib/vtu/payload-crypto'
import { SmeApiError, smeApiRequest, getSmeApiStatus, getSmeApiData, getSmeApiProviderReference } from '@/lib/vtu/smeapi'
import { paystackApiUrl } from '@/lib/payments/paystack-url'

export async function completePaystackBillPurchase(reference: string, ownerId?: string, guestOnly = false) {
  const [purchase] = await db.select().from(platformBillPurchase)
    .where(ownerId
      ? and(eq(platformBillPurchase.paymentReference, reference), eq(platformBillPurchase.createdBy, ownerId))
      : guestOnly
        ? and(
          eq(platformBillPurchase.paymentReference, reference),
          isNotNull(platformBillPurchase.payerEmail),
          isNull(platformBillPurchase.createdBy),
        )
        : eq(platformBillPurchase.paymentReference, reference))
    .limit(1)

  if (!purchase) return { status: 'NOT_FOUND' as const }
  if (purchase.status === 'SUCCESS') return { status: 'SUCCESS' as const, purchaseId: purchase.id }
  if (purchase.status === 'PROCESSING' && purchase.encryptedProviderPayload && purchase.paymentReference) {
    const providerPayload = decryptVtuPayload(purchase.encryptedProviderPayload)
    const providerStatusReference = purchase.providerReference
      || (typeof providerPayload.ref === 'string' ? providerPayload.ref : null)
    if (!providerStatusReference) {
      return { status: 'PROCESSING' as const, purchaseId: purchase.id }
    }
    const statusResult = await getSmeApiStatus(providerStatusReference)
    if (statusResult.status === 'processing') {
      return { status: 'PROCESSING' as const, purchaseId: purchase.id }
    }
    if (statusResult.status === 'failed') {
      await db.update(platformBillPurchase).set({
        status: 'FAILED',
        encryptedProviderPayload: null,
        updatedAt: new Date(),
      }).where(and(
        eq(platformBillPurchase.id, purchase.id),
        eq(platformBillPurchase.status, 'PROCESSING'),
      ))
      return { status: 'FAILED' as const, purchaseId: purchase.id }
    }
    const providerData = getSmeApiData(statusResult)
    const providerReference = getSmeApiProviderReference(statusResult) || providerStatusReference
    await db.update(platformBillPurchase).set({
      status: 'SUCCESS',
      providerReference,
      encryptedProviderResult: encryptVtuResult(providerData),
      encryptedProviderPayload: null,
      updatedAt: new Date(),
    }).where(and(
      eq(platformBillPurchase.id, purchase.id),
      eq(platformBillPurchase.status, 'PROCESSING'),
    ))
    return { status: 'SUCCESS' as const, purchaseId: purchase.id, data: providerData }
  }
  if (purchase.status !== 'PENDING_PAYMENT' || !purchase.encryptedProviderPayload) {
    return { status: purchase.status as string, purchaseId: purchase.id }
  }

  const secret = process.env.PAYSTACK_SECRET_KEY
  if (!secret) throw new Error('Paystack is not configured.')
  const verification = await fetch(paystackApiUrl(`/transaction/verify/${encodeURIComponent(reference)}`), {
    headers: { Authorization: `Bearer ${secret}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  })
  const payload: unknown = await verification.json().catch(() => null)
  if (!verification.ok || !isRecord(payload) || payload.status !== true || !isRecord(payload.data)) {
    throw new Error('Paystack payment could not be verified.')
  }

  const payment = payload.data
  if (payment.reference !== reference) throw new Error('Paystack returned a mismatched payment reference.')
  if (payment.status !== 'success') {
    if (payment.status === 'failed' || payment.status === 'abandoned') {
      await db.update(platformBillPurchase).set({
        status: 'FAILED',
        encryptedProviderPayload: null,
        updatedAt: new Date(),
      }).where(and(
        eq(platformBillPurchase.id, purchase.id),
        eq(platformBillPurchase.status, 'PENDING_PAYMENT'),
      ))
      return { status: 'FAILED' as const, purchaseId: purchase.id }
    }
    return { status: 'PENDING_PAYMENT' as const, purchaseId: purchase.id }
  }

  const amountKobo = Math.round(Number(purchase.amount) * 100)
  if (payment.currency !== 'NGN' || payment.amount !== amountKobo) {
    await db.update(platformBillPurchase).set({
      status: 'PAYMENT_MISMATCH',
      encryptedProviderPayload: null,
      updatedAt: new Date(),
    }).where(and(
      eq(platformBillPurchase.id, purchase.id),
      eq(platformBillPurchase.status, 'PENDING_PAYMENT'),
    ))
    return { status: 'PAYMENT_MISMATCH' as const, purchaseId: purchase.id }
  }

  const providerPayload = decryptVtuPayload(purchase.encryptedProviderPayload)
  const [claimed] = await db.update(platformBillPurchase).set({
    status: 'FULFILLING',
    updatedAt: new Date(),
  }).where(and(
    eq(platformBillPurchase.id, purchase.id),
    eq(platformBillPurchase.status, 'PENDING_PAYMENT'),
  )).returning({ id: platformBillPurchase.id })

  if (!claimed) {
    const [current] = await db.select({ status: platformBillPurchase.status })
      .from(platformBillPurchase).where(eq(platformBillPurchase.id, purchase.id)).limit(1)
    return { status: current?.status || 'UNKNOWN', purchaseId: purchase.id }
  }

  try {
    const result = await smeApiRequest(providerPathForService(purchase.service), providerPayload)
    if (result.status === 'processing') {
      const providerReference = getSmeApiProviderReference(result)
        || (typeof providerPayload.ref === 'string' ? providerPayload.ref : null)
      await db.update(platformBillPurchase).set({
        status: 'PROCESSING',
        providerReference,
        updatedAt: new Date(),
      }).where(and(
        eq(platformBillPurchase.id, purchase.id),
        eq(platformBillPurchase.status, 'FULFILLING'),
      ))
      return { status: 'PROCESSING' as const, purchaseId: purchase.id, providerReference }
    }
    const providerReference = getSmeApiProviderReference(result)
      || (typeof providerPayload.ref === 'string' ? providerPayload.ref : null)
    const providerData = getSmeApiData(result)
    await db.update(platformBillPurchase).set({
      status: 'SUCCESS',
      providerReference,
      encryptedProviderResult: encryptVtuResult(providerData),
      encryptedProviderPayload: null,
      updatedAt: new Date(),
    }).where(and(
      eq(platformBillPurchase.id, purchase.id),
      eq(platformBillPurchase.status, 'FULFILLING'),
    ))
    return { status: 'SUCCESS' as const, purchaseId: purchase.id, data: providerData }
  } catch (error) {
    const status = error instanceof SmeApiError && error.outcome === 'REJECTED' ? 'FAILED' : 'UNKNOWN'
    await db.update(platformBillPurchase).set({
      status,
      encryptedProviderPayload: null,
      updatedAt: new Date(),
    }).where(and(
      eq(platformBillPurchase.id, purchase.id),
      eq(platformBillPurchase.status, 'FULFILLING'),
    ))
    console.error('Paystack-funded bill fulfillment did not complete.', { purchaseId: purchase.id, status })
    return { status, purchaseId: purchase.id }
  }
}

function providerPathForService(service: string) {
  switch (service) {
    case 'AIRTIME': return '/api/airtime'
    case 'DATA': return '/api/data/'
    case 'ELECTRICITY': return '/api/electricity/'
    case 'CABLE': return '/api/cabletv/'
    case 'EXAM_PIN': return '/api/exam/'
    case 'DATA_PIN': return '/api/datapin/'
    case 'RECHARGE_PIN': return '/api/rechargepin/'
    case 'BULK_SMS': return '/api/bulksms/'
    case 'SMILE_DATA': return '/api/smile-data/'
    case 'ALPHA_TOPUP': return '/api/alphatopup/'
    case 'KIRANI': return '/api/kirani/'
    case 'NIN_VERIFY': return '/api/nin/'
    case 'BVN_VERIFY': return '/api/bvn/'
    case 'PNV_VERIFY': return '/api/pnv/'
    case 'TIN_VERIFY': return '/api/tin/'
    case 'TIN_REGISTER': return '/api/v1/tin/register/'
    default: throw new Error('Stored bill service is invalid.')
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
