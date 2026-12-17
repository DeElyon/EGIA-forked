import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getTrustedClientIp } from '@/lib/auth/trusted-client-ip'
import { rateLimit } from '@/lib/rate-limit'
import { getSmeApiStatus } from '@/lib/vtu/smeapi'
import { hasSameOrigin } from '@/lib/wallet/server'

const schema = z.object({ reference: z.string().trim().min(8).max(128) }).strict()

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: 'Cross-origin requests are not allowed.' }, { status: 403 })
  }
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'A valid provider reference is required.' }, { status: 400 })
  }
  const ip = getTrustedClientIp(request.headers) || 'unresolved'
  const limit = rateLimit(`public-bill-status:${ip}:${parsed.data.reference}`, 10, 10 * 60)
  if (!limit.allowed) {
    return NextResponse.json({ error: 'Too many status requests. Try again shortly.' }, {
      status: 429,
      headers: { 'Retry-After': String(limit.retryAfter) },
    })
  }
  try {
    const result = await getSmeApiStatus(parsed.data.reference)
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('SMEAPI transaction status could not be loaded.', error)
    return NextResponse.json({ error: 'Transaction status could not be loaded.' }, { status: 502 })
  }
}
