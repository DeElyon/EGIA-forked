import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { walletTransaction } from '@/lib/db/schema'
import { verifyPaystackPayment } from '@/lib/payments/service'
import { getWalletContext } from '@/lib/wallet/server'

export async function GET(_request: Request, context: { params: Promise<{ reference: string }> }) {
  try {
    const { reference } = await context.params
    if (!/^[a-zA-Z0-9_-]{8,100}$/.test(reference)) {
      return NextResponse.json({ error: 'A valid payment reference is required.' }, { status: 400 })
    }
    const actor = await getWalletContext()
    const funding = await db.query.walletTransaction.findFirst({
      where: and(
        eq(walletTransaction.reference, reference),
        eq(walletTransaction.userId, actor.userId),
        eq(walletTransaction.type, 'WALLET_FUNDING'),
      ),
      columns: { status: true, amount: true, paystackFees: true, amountCharged: true, amountRequested: true },
    })
    if (!funding) return NextResponse.json({ error: 'Wallet funding transaction was not found.' }, { status: 404 })
    if (funding.status === 'SUCCESS') {
      return NextResponse.json({
        success: true,
        status: 'success',
        amountRequested: funding.amountRequested || funding.amount,
        paystackFees: funding.paystackFees,
        amountCharged: funding.amountCharged,
      }, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (funding.status !== 'PENDING') {
      return NextResponse.json({ success: false, status: funding.status.toLowerCase() }, { headers: { 'Cache-Control': 'no-store' } })
    }
    const verified = await verifyPaystackPayment({ reference })
    if (!verified.success && verified.status === 'failed') {
      return NextResponse.json({ success: false, status: verified.status, error: verified.error || 'Payment could not be verified.' }, { status: 400 })
    }
    return NextResponse.json({ success: verified.success, status: verified.status }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in before verifying a wallet deposit.' }, { status: 401 })
    console.error('Wallet deposit verification failed.', error)
    return NextResponse.json({ error: 'Wallet deposit could not be verified yet.' }, { status: 502 })
  }
}
