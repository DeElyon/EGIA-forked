import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getBillCatalog, type BillService } from '@/lib/vtu/products'
import { SmeApiError } from '@/lib/vtu/smeapi'
import { getWalletContext } from '@/lib/wallet/server'

const querySchema = z.object({
  service: z.enum([
    'DATA', 'AIRTIME', 'ELECTRICITY', 'CABLE', 'EXAM_PIN', 'DATA_PIN',
    'RECHARGE_PIN', 'BULK_SMS', 'SMILE_DATA', 'ALPHA_TOPUP', 'KIRANI',
    'NIN_VERIFY', 'BVN_VERIFY', 'PNV_VERIFY', 'TIN_VERIFY', 'TIN_REGISTER',
  ]),
  providerId: z.string().trim().max(64).optional(),
  boardId: z.string().trim().max(64).optional(),
  networkId: z.string().trim().max(64).optional(),
})

export async function GET(request: Request) {
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) return NextResponse.json({ error: 'Choose a supported bill service.' }, { status: 400 })

  try {
    const actor = await getWalletContext()
    if (actor.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Super Admin access is required.' }, { status: 403 })

    const { service, providerId, boardId, networkId } = parsed.data
    const data = await getBillCatalog(service as BillService, providerId, boardId, networkId)
    return NextResponse.json({ data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in as a Super Admin.' }, { status: 401 })
    }
    if (error instanceof Error && error.message.includes('SMEAPI') && error.message.includes('not configured')) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    console.error('VTU catalog request failed.', error)
    if (error instanceof SmeApiError) {
      return NextResponse.json({
        error: error.outcome === 'REJECTED'
          ? 'SMEAPI rejected the catalog request. Check the server API key and service access.'
          : 'SMEAPI could not be reached. Try again shortly.',
      }, { status: 502 })
    }
    return NextResponse.json({ error: 'Bill service options could not be loaded.' }, { status: 502 })
  }
}
