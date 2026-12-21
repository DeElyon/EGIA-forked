import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { and, desc, eq, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { platformBillPurchase, walletAccount, walletSecurity, walletTransaction } from '@/lib/db/schema'
import { rateLimit } from '@/lib/rate-limit'
import { SmeApiError, smeApiRequest, getSmeApiData, getSmeApiProviderReference } from '@/lib/vtu/smeapi'
import { assertVtuEncryptionKeyConfigured, decryptVtuResultOrNull, encryptVtuPayload, encryptVtuResult } from '@/lib/vtu/payload-crypto'
import { billPurchaseSchema, resolveBill } from '@/lib/vtu/products'
import { notifyWalletPinLockout } from '@/lib/wallet/notifications'
import { getOrCreateWallet, getWalletContext, hasSameOrigin } from '@/lib/wallet/server'
import { paystackApiUrl } from '@/lib/payments/paystack-url'
import { safeErrorMessage } from '@/lib/user-facing-error'

const requestSchema = z.object({
  paymentMethod: z.enum(['WALLET', 'PAYSTACK', 'PROVIDER_BALANCE']),
  pin: z.string().regex(/^\d{6}$/).optional(),
  bill: billPurchaseSchema,
}).strict()
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function GET() {
  try {
    const actor = await getWalletContext()
    if (actor.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Super Admin access is required.' }, { status: 403 })
    const purchases = await db.select({
      id: platformBillPurchase.id,
      service: platformBillPurchase.service,
      status: platformBillPurchase.status,
      paymentMethod: platformBillPurchase.paymentMethod,
      paymentReference: platformBillPurchase.paymentReference,
      amount: platformBillPurchase.amount,
      providerReference: platformBillPurchase.providerReference,
      recipientMasked: platformBillPurchase.recipientMasked,
      description: platformBillPurchase.description,
      encryptedProviderResult: platformBillPurchase.encryptedProviderResult,
      createdAt: platformBillPurchase.createdAt,
    }).from(platformBillPurchase)
      .where(eq(platformBillPurchase.createdBy, actor.userId))
      .orderBy(desc(platformBillPurchase.createdAt)).limit(50)
    const history = purchases.map(({ encryptedProviderResult, ...purchase }) => ({
      ...purchase,
      providerResult: encryptedProviderResult ? decryptVtuResultOrNull(encryptedProviderResult) : null,
    }))
    const wallet = await getOrCreateWallet(actor)
    return NextResponse.json({ purchases: history, walletBalance: wallet.balance }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in as a Super Admin.' }, { status: 401 })
    }
    console.error('VTU purchase history could not be loaded.', error)
    return NextResponse.json({ error: 'Purchase history could not be loaded.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    return await handlePurchase(request)
  } catch (error) {
    console.error('Super Admin VTU purchase request failed unexpectedly.', error)
    if (isMissingPurchaseTable(error)) {
      return NextResponse.json({
        error: 'Utility purchases are temporarily unavailable. Please try again later.',
      }, { status: 503 })
    }
    return NextResponse.json({ error: 'The purchase could not be started. Check the server configuration and retry.' }, { status: 500 })
  }
}

async function handlePurchase(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin requests are not allowed.' }, { status: 403 })
  const parsed = requestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter valid details for the selected bill service and payment method.' }, { status: 400 })
  const idempotencyKey = request.headers.get('x-idempotency-key') || ''
  if (!UUID_PATTERN.test(idempotencyKey)) {
    return NextResponse.json({ error: 'A valid X-Idempotency-Key UUID is required.' }, { status: 400 })
  }

  let actor
  try {
    actor = await getWalletContext()
    if (actor.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Super Admin access is required.' }, { status: 403 })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in as a Super Admin.' }, { status: 401 })
    }
    console.error('VTU purchase authorization failed.', error)
    return NextResponse.json({ error: 'The purchase could not be authorized.' }, { status: 500 })
  }
  const limit = rateLimit(`super-admin-vtu:${actor.userId}`, 5, 10 * 60)
  if (!limit.allowed) return NextResponse.json({ error: 'Purchase limit reached. Try again later.' }, { status: 429, headers: { 'Retry-After': String(limit.retryAfter) } })

  const paymentMethod = parsed.data.paymentMethod
  const pin = parsed.data.pin

  if (paymentMethod === 'PAYSTACK' && !actor.email) {
    return NextResponse.json({ error: 'Add a verified email address before paying with Paystack.' }, { status: 400 })
  }

  let resolved
  try {
    assertVtuEncryptionKeyConfigured()
    resolved = await resolveBill(parsed.data.bill, idempotencyKey)
  } catch (error) {
    if (error instanceof Error && error.message.includes('not configured')) {
      return NextResponse.json({ error: safeErrorMessage(error, 'Utility services are temporarily unavailable.') }, { status: 503 })
    }
    if (error instanceof Error && error.message.startsWith('Choose a valid')) {
      return NextResponse.json({ error: safeErrorMessage(error, 'Choose a valid bill option and try again.') }, { status: 400 })
    }
    if (error instanceof SmeApiError && error.outcome === 'REJECTED') {
      return NextResponse.json({ error: safeErrorMessage(error, 'The utility provider could not accept this purchase.') }, { status: 502 })
    }
    if (error instanceof Error && (error.message.includes('price') || error.message.includes('amount'))) {
      return NextResponse.json({ error: safeErrorMessage(error, 'The provider price could not be confirmed. Please try again.') }, { status: 502 })
    }
    console.error('VTU product validation failed.', error)
    return NextResponse.json({ error: 'The selected bill details could not be validated.' }, { status: 502 })
  }

  const purchaseId = randomUUID()
  const paymentReference = paymentMethod === 'PAYSTACK' ? `bill-${idempotencyKey}` : null
  const baseUrl = process.env.NEXT_SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin
  const callbackUrl = `${baseUrl.replace(/\/$/, '')}/dashboard/super-admin/bills`
  const encryptedProviderPayload = paymentMethod === 'PAYSTACK'
    ? encryptVtuPayload(resolved.providerBody)
    : null

  const [created] = await db.insert(platformBillPurchase).values({
    id: purchaseId,
    idempotencyKey,
    createdBy: actor.userId,
    schoolId: actor.schoolId || null,
    service: parsed.data.bill.service,
    status: paymentMethod === 'PAYSTACK' ? 'INITIALIZING_PAYMENT' : 'PROCESSING',
    paymentMethod,
    paymentReference,
    encryptedProviderPayload,
    amount: resolved.amount.toFixed(2),
    recipientMasked: resolved.recipientMasked,
    description: resolved.description,
  }).onConflictDoNothing().returning({ id: platformBillPurchase.id })

  if (!created) {
    const [existing] = await db.select({ status: platformBillPurchase.status })
      .from(platformBillPurchase).where(eq(platformBillPurchase.idempotencyKey, idempotencyKey)).limit(1)
    return NextResponse.json({
      error: existing?.status === 'INITIALIZING_PAYMENT' || existing?.status === 'PROCESSING'
        ? 'This purchase is still processing.' : 'This purchase reference has already been used. Check purchase history before retrying.',
      status: existing?.status || 'UNKNOWN',
    }, { status: 409 })
  }

  if (paymentMethod === 'PAYSTACK') {
    if (!paymentReference) {
      return NextResponse.json({ error: 'Payment reference is required.' }, { status: 400 })
    }
    return initializePaystack(actor.email, purchaseId, paymentReference, resolved.amount, callbackUrl)
  }
  if (paymentMethod === 'WALLET') {
    if (!pin) {
      return NextResponse.json({ error: 'Enter your six-digit wallet PIN.' }, { status: 400 })
    }
    return await payFromWallet({
      actor,
      purchaseId,
      reference: idempotencyKey,
      amount: resolved.amount,
      pin,
      providerPath: resolved.providerPath,
      providerBody: resolved.providerBody,
    })
  }
  if (paymentMethod === 'PROVIDER_BALANCE') {
    try {
      const result = await smeApiRequest(resolved.providerPath, resolved.providerBody)
      const providerReference = getSmeApiProviderReference(result)
        || (typeof resolved.providerBody.ref === 'string' ? resolved.providerBody.ref : null)
      const providerData = getSmeApiData(result)
      if (result.status === 'processing') {
        await db.update(platformBillPurchase).set({
          status: 'PROCESSING',
          providerReference,
          encryptedProviderResult: encryptVtuResult(providerData),
          updatedAt: new Date(),
        }).where(and(eq(platformBillPurchase.id, purchaseId), eq(platformBillPurchase.status, 'PROCESSING')))
        return NextResponse.json({ success: true, purchaseId, status: 'PROCESSING', amount: resolved.amount, providerReference, data: providerData }, { status: 202, headers: { 'Cache-Control': 'no-store' } })
      }
      await db.update(platformBillPurchase).set({
        status: 'SUCCESS',
        providerReference,
        encryptedProviderResult: encryptVtuResult(providerData),
        updatedAt: new Date(),
      }).where(and(eq(platformBillPurchase.id, purchaseId), eq(platformBillPurchase.status, 'PROCESSING')))
      return NextResponse.json({ success: true, purchaseId, status: 'SUCCESS', amount: resolved.amount, providerReference, data: providerData }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
    } catch (error) {
      const rejected = error instanceof SmeApiError && error.outcome === 'REJECTED'
      await db.update(platformBillPurchase).set({ status: rejected ? 'FAILED' : 'UNKNOWN', updatedAt: new Date() })
        .where(and(eq(platformBillPurchase.id, purchaseId), eq(platformBillPurchase.status, 'PROCESSING')))
      return NextResponse.json({
        error: rejected ? 'SMEAPI declined the purchase.' : 'The provider outcome could not be confirmed. Check purchase history before retrying.',
        purchaseId,
        status: rejected ? 'FAILED' : 'UNKNOWN',
      }, { status: rejected ? 502 : 202 })
    }
  }
  return NextResponse.json({ error: 'Choose a valid payment method.' }, { status: 400 })
}

function isMissingPurchaseTable(error: unknown) {
  if (!error || typeof error !== 'object') return false
  const value = error as { code?: unknown; message?: unknown }
  return value.code === '42P01'
    || (typeof value.message === 'string' && /relation ["']?platform_bill_purchase["']? does not exist/i.test(value.message))
}

async function initializePaystack(email: string, purchaseId: string, reference: string, amount: number, callbackUrl: string) {
  const secret = process.env.PAYSTACK_SECRET_KEY
  if (!secret) {
    await markPurchase(purchaseId, 'FAILED')
    return NextResponse.json({ error: 'Paystack is not configured.' }, { status: 503 })
  }
  try {
    const response = await fetch(paystackApiUrl('/transaction/initialize'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        amount: Math.round(amount * 100),
        currency: 'NGN',
        reference,
        callback_url: callbackUrl,
        metadata: { purchaseId, role: 'SUPER_ADMIN' },
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
    const result: unknown = await response.json().catch(() => null)
    if (!response.ok || typeof result !== 'object' || result === null || (result as { status?: unknown; data?: unknown }).status !== true || typeof (result as { data?: { authorization_url?: unknown } }).data?.authorization_url !== 'string') {
      await markPurchase(purchaseId, 'FAILED')
      return NextResponse.json({ error: 'Paystack could not start the payment. No bill was purchased.' }, { status: 502 })
    }
    await db.update(platformBillPurchase).set({
      status: 'PENDING_PAYMENT',
      updatedAt: new Date(),
    }).where(and(eq(platformBillPurchase.id, purchaseId), eq(platformBillPurchase.status, 'INITIALIZING_PAYMENT')))
    return NextResponse.json({
      success: true,
      purchaseId,
      status: 'PENDING_PAYMENT',
      authorizationUrl: (result as { data: { authorization_url: string } }).data.authorization_url,
      amount,
      reference,
    }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('Paystack initialization outcome is uncertain.', { purchaseId, error })
    await markPurchase(purchaseId, 'UNKNOWN')
    return NextResponse.json({
      error: 'Payment initialization could not be confirmed. Check purchase history before trying again.',
      purchaseId,
      status: 'UNKNOWN',
    }, { status: 502 })
  }
}

async function payFromWallet(input: {
  actor: Awaited<ReturnType<typeof getWalletContext>>
  purchaseId: string
  reference: string
  amount: number
  pin: string
  providerPath: string
  providerBody: Record<string, string | number | boolean>
}) {
  const wallet = await getOrCreateWallet(input.actor)

  let securityMissing = false
  let manuallyLocked = false
  let temporarilyLocked = false
  let incorrectPin = false
  let insufficientFunds = false
  const transactionId = randomUUID()
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT user_id FROM public.wallet_security WHERE user_id = ${input.actor.userId} FOR UPDATE`)
    const [security] = await tx.select().from(walletSecurity)
      .where(eq(walletSecurity.userId, input.actor.userId)).limit(1)
    if (!security?.pinHash) {
      securityMissing = true
      return
    }
    const now = new Date()
    if (security.isWalletLocked) {
      manuallyLocked = true
      return
    }
    if (security.pinLockedUntil && security.pinLockedUntil > now) {
      temporarilyLocked = true
      return
    }
    const validPin = await bcrypt.compare(input.pin, security.pinHash)
    if (!validPin) {
      incorrectPin = true
      const attempts = security.pinAttempts + 1
      temporarilyLocked = attempts >= 3
      await tx.update(walletSecurity).set({
        pinAttempts: temporarilyLocked ? 0 : attempts,
        pinLockedUntil: temporarilyLocked ? new Date(now.getTime() + 15 * 60 * 1000) : null,
        updatedAt: now,
      }).where(eq(walletSecurity.userId, input.actor.userId))
      return
    }
    await tx.update(walletSecurity).set({ pinAttempts: 0, pinLockedUntil: null, updatedAt: now })
      .where(eq(walletSecurity.userId, input.actor.userId))

    await tx.execute(sql`
      SELECT id FROM public.wallet_account
      WHERE id = ${wallet.id} FOR UPDATE
    `)
    const [currentWallet] = await tx.select().from(walletAccount)
      .where(eq(walletAccount.id, wallet.id))
      .limit(1)
    if (!currentWallet) throw new Error('WALLET_NOT_FOUND')
    if (Number(currentWallet.balance) < input.amount) {
      insufficientFunds = true
      return
    }
    await tx.update(walletAccount).set({
      balance: sql`${walletAccount.balance} - ${input.amount.toFixed(2)}`,
      updatedAt: now,
    }).where(eq(walletAccount.id, wallet.id))
    await tx.insert(walletTransaction).values({
      id: transactionId,
      reference: input.reference,
      walletId: wallet.id,
      schoolId: input.actor.schoolId || null,
      userId: input.actor.userId,
      type: 'BILL_PAYMENT',
      status: 'PENDING',
      amount: (-input.amount).toFixed(2),
      metadata: { purchaseId: input.purchaseId, currency: 'NGN', role: 'SUPER_ADMIN' },
    })
  })

  if (securityMissing || manuallyLocked || temporarilyLocked || incorrectPin || insufficientFunds) {
    await markPurchase(input.purchaseId, 'FAILED')
    if (securityMissing) return NextResponse.json({ error: 'Set a six-digit wallet PIN before paying bills.' }, { status: 403 })
    if (manuallyLocked) return NextResponse.json({ error: 'Wallet is locked. Use the secure wallet unlock flow.' }, { status: 403 })
    if (temporarilyLocked) {
      if (incorrectPin) {
        try {
          await notifyWalletPinLockout(input.actor)
        } catch (error) {
          console.error('Wallet PIN lockout notification could not be completed.', error)
        }
      }
      return NextResponse.json({ error: 'Wallet PIN is temporarily locked. Try again later.' }, { status: 429 })
    }
    if (incorrectPin) return NextResponse.json({ error: 'Incorrect wallet PIN.' }, { status: 401 })
    return NextResponse.json({ error: 'Insufficient funds in your wallet.' }, { status: 400 })
  }

  try {
    const result = await smeApiRequest(input.providerPath, input.providerBody)
    const providerReference = getSmeApiProviderReference(result)
      || (typeof input.providerBody.ref === 'string' ? input.providerBody.ref : null)
    const providerData = getSmeApiData(result)
    if (result.status === 'processing') {
      await db.update(platformBillPurchase).set({
        status: 'PROCESSING',
        providerReference,
        encryptedProviderResult: encryptVtuResult(providerData),
        updatedAt: new Date(),
      }).where(and(eq(platformBillPurchase.id, input.purchaseId), eq(platformBillPurchase.status, 'PROCESSING')))
      return NextResponse.json({ success: true, purchaseId: input.purchaseId, status: 'PROCESSING', amount: input.amount, providerReference, data: providerData }, { status: 202, headers: { 'Cache-Control': 'no-store' } })
    }
    await db.transaction(async (tx) => {
      await tx.update(platformBillPurchase).set({
        status: 'SUCCESS',
        providerReference,
        encryptedProviderResult: encryptVtuResult(providerData),
        updatedAt: new Date(),
      }).where(and(eq(platformBillPurchase.id, input.purchaseId), eq(platformBillPurchase.status, 'PROCESSING')))
      await tx.update(walletTransaction).set({ status: 'SUCCESS', updatedAt: new Date() })
        .where(eq(walletTransaction.id, transactionId))
    })
    return NextResponse.json({
      success: true,
      purchaseId: input.purchaseId,
      status: 'SUCCESS',
      amount: input.amount,
      providerReference,
      data: providerData,
    }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof SmeApiError && error.outcome === 'REJECTED') {
      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM public.wallet_account WHERE id = ${wallet.id} FOR UPDATE`)
        await tx.update(walletAccount).set({
          balance: sql`${walletAccount.balance} + ${input.amount.toFixed(2)}`,
          updatedAt: new Date(),
        }).where(eq(walletAccount.id, wallet.id))
        await tx.update(walletTransaction).set({ status: 'FAILED', updatedAt: new Date() })
          .where(eq(walletTransaction.id, transactionId))
        await tx.update(platformBillPurchase).set({
          status: 'FAILED',
          updatedAt: new Date(),
        }).where(eq(platformBillPurchase.id, input.purchaseId))
      })
      return NextResponse.json({ error: 'The provider declined the purchase; wallet funds were restored.' }, { status: 502 })
    }
    await db.update(platformBillPurchase).set({ status: 'UNKNOWN', updatedAt: new Date() })
      .where(eq(platformBillPurchase.id, input.purchaseId))
    console.error('Wallet bill provider outcome is uncertain; funds remain reserved.', { purchaseId: input.purchaseId })
    return NextResponse.json({
      error: 'The provider outcome is being confirmed. Funds remain reserved; check purchase history before retrying.',
      purchaseId: input.purchaseId,
      status: 'UNKNOWN',
    }, { status: 202 })
  }
}

async function markPurchase(id: string, status: string) {
  await db.update(platformBillPurchase).set({ status, encryptedProviderPayload: null, updatedAt: new Date() })
    .where(eq(platformBillPurchase.id, id))
}
