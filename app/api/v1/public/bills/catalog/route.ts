import { NextResponse } from 'next/server'
import { BILL_SERVICES, getBillCatalog, type BillService } from '@/lib/vtu/products'
import { SmeApiError } from '@/lib/vtu/smeapi'
import { getTrustedClientIp } from '@/lib/auth/trusted-client-ip'
import { rateLimit } from '@/lib/rate-limit'

export async function GET(request: Request) {
  const ip = getTrustedClientIp(request.headers) || 'unresolved'
  const limit = rateLimit(`public-bill-catalog:${ip}`, 60, 10 * 60)
  if (!limit.allowed) {
    return NextResponse.json({ error: 'Too many catalog requests. Try again shortly.' }, {
      status: 429,
      headers: { 'Retry-After': String(limit.retryAfter) },
    })
  }

  const params = new URL(request.url).searchParams
  const service = params.get('service') || ''
  if (!BILL_SERVICES.includes(service as BillService)) {
    return NextResponse.json({ error: 'Choose a supported bill service.' }, { status: 400 })
  }
  try {
    const data = await getBillCatalog(
      service as BillService,
      params.get('providerId') || undefined,
      params.get('boardId') || undefined,
      params.get('networkId') || undefined,
    )
    return NextResponse.json({ data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'SMEAPI VTU services are not configured.') {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    console.error('Public bill catalog could not be loaded.', error)
    if (error instanceof SmeApiError) {
      return NextResponse.json({
        error: error.outcome === 'REJECTED'
          ? 'SMEAPI rejected the catalog request. Check the server API key and service access.'
          : 'SMEAPI could not be reached. Try again shortly.',
      }, { status: 502 })
    }
    return NextResponse.json({ error: 'Bill services could not be loaded right now.' }, { status: 502 })
  }
}
