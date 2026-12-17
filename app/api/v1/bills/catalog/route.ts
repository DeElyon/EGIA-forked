import { NextResponse } from 'next/server'
import { BILL_SERVICES, getBillCatalog, type BillService } from '@/lib/vtu/products'
import { SmeApiError } from '@/lib/vtu/smeapi'
import { getWalletContext } from '@/lib/wallet/server'

export async function GET(request: Request) {
  try {
    const actor = await getWalletContext()
    if (!['TEACHER', 'SCHOOL_ADMIN', 'PARENT'].includes(actor.role)) {
      return NextResponse.json({ error: 'Your role is not permitted to buy bills.' }, { status: 403 })
    }
    const params = new URL(request.url).searchParams
    const service = params.get('service') || ''
    if (!BILL_SERVICES.includes(service as BillService)) {
      return NextResponse.json({ error: 'Choose a supported bill service.' }, { status: 400 })
    }
    const data = await getBillCatalog(service as BillService, params.get('providerId') || undefined, params.get('boardId') || undefined, params.get('networkId') || undefined)
    return NextResponse.json({ data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in to view bill services.' }, { status: 401 })
    }
    if (error instanceof Error && error.message === 'SMEAPI VTU services are not configured.') {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    console.error('Bill catalog could not be loaded.', error)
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
