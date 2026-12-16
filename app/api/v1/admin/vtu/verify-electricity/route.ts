import { NextResponse } from 'next/server'
import { z } from 'zod'
import { directCouponRequest } from '@/lib/vtu/directcoupon'
import { getWalletContext, hasSameOrigin } from '@/lib/wallet/server'

const schema = z.object({
  providerId: z.string().trim().min(1).max(64),
  meterNumber: z.string().trim().min(5).max(32).regex(/^[A-Za-z0-9-]+$/),
  meterType: z.enum(['PREPAID', 'POSTPAID']),
}).strict()

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid provider, meter number, and meter type.' }, { status: 400 })

  try {
    const actor = await getWalletContext()
    if (actor.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Super Admin access is required.' }, { status: 403 })
    const result = await directCouponRequest('/api/electricity?verify', {
      method: 'POST',
      body: {
        provider_id: parsed.data.providerId,
        meter_number: parsed.data.meterNumber,
        type: parsed.data.meterType.toLowerCase(),
      },
    })
    return NextResponse.json({ data: result.data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in as a Super Admin.' }, { status: 401 })
    }
    console.error('Electricity meter verification failed.')
    return NextResponse.json({ error: 'The meter could not be verified. Check the details and try again.' }, { status: 502 })
  }
}
