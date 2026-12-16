import { NextResponse } from 'next/server'
import { z } from 'zod'
import { completePaystackBillPurchase } from '@/lib/vtu/complete-paystack-purchase'
import { getWalletContext, hasSameOrigin } from '@/lib/wallet/server'

const schema = z.object({ reference: z.string().trim().min(8).max(128) }).strict()

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'A valid payment reference is required.' }, { status: 400 })
  try {
    const actor = await getWalletContext()
    if (!['TEACHER', 'SCHOOL_ADMIN', 'PARENT'].includes(actor.role)) {
      return NextResponse.json({ error: 'Your role is not permitted to confirm bill payments.' }, { status: 403 })
    }
    const result = await completePaystackBillPurchase(parsed.data.reference, actor.userId)
    if (result.status === 'NOT_FOUND') return NextResponse.json({ error: 'Bill payment was not found.' }, { status: 404 })
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in to confirm your bill payment.' }, { status: 401 })
    }
    console.error('Paystack bill payment could not be confirmed.', error)
    return NextResponse.json({ error: 'Payment status could not be confirmed yet.' }, { status: 502 })
  }
}
