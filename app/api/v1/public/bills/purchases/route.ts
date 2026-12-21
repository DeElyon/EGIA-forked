import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { platformBillPurchase } from '@/lib/db/schema'
import { getTrustedClientIp } from '@/lib/auth/trusted-client-ip'
import { rateLimit } from '@/lib/rate-limit'
import { paystackApiUrl } from '@/lib/payments/paystack-url'
import { assertVtuEncryptionKeyConfigured, encryptVtuPayload } from '@/lib/vtu/payload-crypto'
import { billPurchaseSchema, resolveBill } from '@/lib/vtu/products'
import { hasSameOrigin } from '@/lib/wallet/server'
import { safeErrorMessage } from '@/lib/user-facing-error'

const requestSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  bill: billPurchaseSchema,
}).strict()
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: 'Cross-origin requests are not allowed.' }, { status: 403 })
  }
  const parsed = requestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Enter a valid email address and bill service details.' }, { status: 400 })
  }
  const idempotencyKey = request.headers.get('x-idempotency-key') || ''
  if (!UUID_PATTERN.test(idempotencyKey)) {
    return NextResponse.json({ error: 'A valid X-Idempotency-Key UUID is required.' }, { status: 400 })
  }

  const email = parsed.data.email
  const emailLimit = rateLimit(`public-bill-purchase:${email}`, 5, 60 * 60)
  const ip = getTrustedClientIp(request.headers)
  const ipLimit = ip ? rateLimit(`public-bill-purchase-ip:${ip}`, 15, 60 * 60) : null
  if (!emailLimit.allowed || (ipLimit && !ipLimit.allowed)) {
    const retryAfter = Math.max(emailLimit.retryAfter, ipLimit?.retryAfter || 0)
    return NextResponse.json({ error: 'Purchase limit reached. Try again later.' }, {
      status: 429,
      headers: { 'Retry-After': String(retryAfter) },
    })
  }

  try {
    assertVtuEncryptionKeyConfigured()
    const resolved = await resolveBill(parsed.data.bill, idempotencyKey)
    const purchaseId = randomUUID()
    const reference = `bill-${randomUUID()}`
    const [created] = await db.insert(platformBillPurchase).values({
      id: purchaseId,
      idempotencyKey,
      createdBy: null,
      payerEmail: email,
      schoolId: null,
      service: parsed.data.bill.service,
      status: 'INITIALIZING_PAYMENT',
      paymentMethod: 'PAYSTACK',
      paymentReference: reference,
      encryptedProviderPayload: encryptVtuPayload(resolved.providerBody),
      amount: resolved.amount.toFixed(2),
      recipientMasked: resolved.recipientMasked,
      description: resolved.description,
    }).onConflictDoNothing().returning({ id: platformBillPurchase.id })

    if (!created) {
      const [existing] = await db.select({
        status: platformBillPurchase.status,
        paymentReference: platformBillPurchase.paymentReference,
      }).from(platformBillPurchase)
        .where(eq(platformBillPurchase.idempotencyKey, idempotencyKey)).limit(1)
      return NextResponse.json({
        error: 'This purchase reference has already been used. Check the payment status before retrying.',
        status: existing?.status || 'UNKNOWN',
        reference: existing?.paymentReference || null,
      }, { status: 409 })
    }

    const secret = process.env.PAYSTACK_SECRET_KEY
    if (!secret) {
      await markPurchase(purchaseId, 'FAILED')
      return NextResponse.json({ error: 'Paystack is not configured.' }, { status: 503 })
    }
    const siteUrl = process.env.NEXT_SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin
    const callbackUrl = `${siteUrl.replace(/\/$/, '')}/utility?reference=${encodeURIComponent(reference)}`
    try {
      const response = await fetch(paystackApiUrl('/transaction/initialize'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          amount: Math.round(resolved.amount * 100),
          currency: 'NGN',
          reference,
          callback_url: callbackUrl,
          metadata: { purchaseId, purchaseType: 'PUBLIC_BILL' },
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      })
      const payload: unknown = await response.json().catch(() => null)
      if (!response.ok || !isRecord(payload) || payload.status !== true ||
        !isRecord(payload.data) || typeof payload.data.authorization_url !== 'string') {
        await markPurchase(purchaseId, 'FAILED')
        return NextResponse.json({ error: 'Paystack could not start the payment. No bill was purchased.' }, { status: 502 })
      }

      await db.update(platformBillPurchase).set({
        status: 'PENDING_PAYMENT',
        updatedAt: new Date(),
      }).where(and(
        eq(platformBillPurchase.id, purchaseId),
        eq(platformBillPurchase.status, 'INITIALIZING_PAYMENT'),
      ))
      return NextResponse.json({
        success: true,
        purchaseId,
        status: 'PENDING_PAYMENT',
        authorizationUrl: payload.data.authorization_url,
        amount: resolved.amount,
        reference,
      }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
    } catch (error) {
      console.error('Public Paystack bill initialization outcome is uncertain.', { purchaseId, error })
      await db.update(platformBillPurchase).set({
        status: 'UNKNOWN',
        updatedAt: new Date(),
      }).where(and(
        eq(platformBillPurchase.id, purchaseId),
        eq(platformBillPurchase.status, 'INITIALIZING_PAYMENT'),
      ))
      return NextResponse.json({
        error: 'Payment initialization could not be confirmed. Contact support with this reference before retrying.',
        status: 'UNKNOWN',
        reference,
      }, { status: 502 })
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('not configured')) {
      return NextResponse.json({ error: safeErrorMessage(error, 'Utility payments are temporarily unavailable.') }, { status: 503 })
    }
    if (error instanceof Error && error.message.startsWith('Choose a valid')) {
      return NextResponse.json({ error: safeErrorMessage(error, 'Choose a valid bill option and try again.') }, { status: 400 })
    }
    if (error instanceof Error && (error.message.includes('price') || error.message.includes('amount'))) {
      return NextResponse.json({ error: safeErrorMessage(error, 'The provider price could not be confirmed. Please try again.') }, { status: 502 })
    }
    const databaseError = getDatabaseError(error)
    console.error('Public bill purchase could not be initialized.', databaseError)
    if (databaseError.code === '23502' && databaseError.column === 'created_by') {
      return NextResponse.json({
        error: 'Guest utility payments are temporarily unavailable. Please try again later.',
      }, { status: 503 })
    }
    return NextResponse.json({ error: 'The selected bill could not be processed.' }, { status: 502 })
  }
}

async function markPurchase(id: string, status: string) {
  await db.update(platformBillPurchase).set({
    status,
    encryptedProviderPayload: null,
    updatedAt: new Date(),
  }).where(eq(platformBillPurchase.id, id))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getDatabaseError(error: unknown) {
  let cause = error
  for (let depth = 0; depth < 4 && isRecord(cause) && cause.cause; depth += 1) {
    cause = cause.cause
  }
  if (!isRecord(cause)) return { name: error instanceof Error ? error.name : 'UnknownError' }
  return {
    name: typeof cause.name === 'string' ? cause.name : 'DatabaseError',
    code: typeof cause.code === 'string' ? cause.code : undefined,
    column: typeof cause.column === 'string' ? cause.column : undefined,
    constraint: typeof cause.constraint === 'string' ? cause.constraint : undefined,
    message: typeof cause.message === 'string' ? cause.message.slice(0, 500) : undefined,
  }
}
