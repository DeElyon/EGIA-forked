import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getTrustedClientIp } from '@/lib/auth/trusted-client-ip'
import { rateLimit } from '@/lib/rate-limit'
import { verifyCableIuc } from '@/lib/vtu/products'
import { hasSameOrigin } from '@/lib/wallet/server'

const schema = z.object({
  providerId: z.string().trim().min(1).max(64),
  iucNumber: z.string().trim().min(5).max(32).regex(/^[A-Za-z0-9-]+$/),
}).strict()

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: 'Cross-origin requests are not allowed.' }, { status: 403 })
  }
  const ip = getTrustedClientIp(request.headers) || 'unresolved'
  const limit = rateLimit(`public-cable-verify:${ip}`, 10, 10 * 60)
  if (!limit.allowed) {
    return NextResponse.json({ error: 'Too many cable verification requests. Try again shortly.' }, {
      status: 429,
      headers: { 'Retry-After': String(limit.retryAfter) },
    })
  }
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter valid cable details.' }, { status: 400 })
  try {
    const data = await verifyCableIuc(parsed.data.providerId, parsed.data.iucNumber)
    return NextResponse.json({ data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('Public cable IUC verification failed.', error)
    return NextResponse.json({ error: 'The cable IUC could not be verified.' }, { status: 502 })
  }
}
