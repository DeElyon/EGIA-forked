import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { verifyPaystackPayment } from '@/lib/payments/service'
import { db } from '@/lib/db'
import { walletTransaction } from '@/lib/db/schema'
import { getOrCreateWallet, getWalletContext, hasSameOrigin } from '@/lib/wallet/server'

const schema = z.object({ reference: z.string().trim().min(8).max(100).regex(/^[a-zA-Z0-9_-]+$/) }).strict()

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'A valid Paystack reference is required.' }, { status: 400 })
  try {
    const context = await getWalletContext()
    if (!['TEACHER', 'SCHOOL_ADMIN', 'PARENT', 'SUPER_ADMIN'].includes(context.role)) {
      return NextResponse.json({ error: 'Your role cannot fund a wallet.' }, { status: 403 })
    }
    const wallet = await getOrCreateWallet(context)
    const funding = await db.query.walletTransaction.findFirst({
      where: and(
        eq(walletTransaction.reference, parsed.data.reference),
        eq(walletTransaction.walletId, wallet.id),
        eq(walletTransaction.userId, context.userId),
        eq(walletTransaction.type, 'WALLET_FUNDING'),
      ),
      columns: { id: true },
    })
    if (!funding) return NextResponse.json({ error: 'Wallet funding transaction was not found.' }, { status: 404 })
    const result = await verifyPaystackPayment({ reference: parsed.data.reference })
    if (!result.success && result.status === 'failed') {
      return NextResponse.json({ error: result.error || 'Wallet funding could not be confirmed.', status: result.status }, { status: 400 })
    }
    return NextResponse.json({ success: result.success, status: result.status }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in to confirm wallet funding.' }, { status: 401 })
    console.error('Wallet funding confirmation failed.', error)
    return NextResponse.json({ error: 'Wallet funding could not be confirmed yet.' }, { status: 502 })
  }
}
