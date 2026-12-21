import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getTrustedClientIp } from '@/lib/auth/trusted-client-ip'
import { rateLimit } from '@/lib/rate-limit'
import { completePaystackBillPurchase } from '@/lib/vtu/complete-paystack-purchase'
import { hasSameOrigin } from '@/lib/wallet/server'

const schema = z.object({ reference: z.string().trim().min(8).max(128) }).strict()

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: 'Cross-origin requests are not allowed.' }, { status: 403 })
  }
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'A valid payment reference is required.' }, { status: 400 })

  const ip = getTrustedClientIp(request.headers) || 'unresolved'
  const limit = rateLimit(`public-bill-confirm:${ip}:${parsed.data.reference}`, 10, 10 * 60)
  if (!limit.allowed) {
    return NextResponse.json({ error: 'Too many payment status requests. Try again shortly.' }, {
      status: 429,
      headers: { 'Retry-After': String(limit.retryAfter) },
    })
  }

  try {
    const result = await completePaystackBillPurchase(parsed.data.reference, undefined, true)
    if (result.status === 'NOT_FOUND') return NextResponse.json({ error: 'Bill payment was not found.' }, { status: 404 })
    // Provider fulfillment can include identity data, PINs, or other sensitive fields.
    // The public receipt only needs the purchase status and opaque purchase ID.
    return NextResponse.json({ status: result.status, purchaseId: result.purchaseId }, {
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    console.error('Public Paystack bill confirmation failed.', error)
    return NextResponse.json({ error: 'Payment status could not be confirmed yet.' }, { status: 502 })
  }
}
