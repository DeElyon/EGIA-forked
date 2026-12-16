import { NextResponse } from 'next/server'
import { z } from 'zod'
import { verifyElectricityMeter } from '@/lib/vtu/products'
import { getWalletContext, hasSameOrigin } from '@/lib/wallet/server'

const schema = z.object({
  providerId: z.string().trim().min(1).max(64),
  meterNumber: z.string().trim().min(5).max(32).regex(/^[A-Za-z0-9-]+$/),
  meterType: z.enum(['PREPAID', 'POSTPAID']),
}).strict()

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter valid meter details.' }, { status: 400 })
  try {
    const actor = await getWalletContext()
    if (!['TEACHER', 'SCHOOL_ADMIN', 'PARENT'].includes(actor.role)) {
      return NextResponse.json({ error: 'Your role is not permitted to verify meters.' }, { status: 403 })
    }
    const data = await verifyElectricityMeter(parsed.data.providerId, parsed.data.meterNumber, parsed.data.meterType)
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in to verify a meter.' }, { status: 401 })
    }
    console.error('Electricity meter verification failed.')
    return NextResponse.json({ error: 'The meter could not be verified. Check the details and try again.' }, { status: 502 })
  }
}
