import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { walletAccount, walletTransaction } from '@/lib/db/schema'
import { paystackAmountMatches } from '@/lib/payments/paystack-security'
import { paystackApiUrl } from '@/lib/payments/paystack-url'

type TransferVerification = {
  status?: string
  amount?: number | string
  currency?: string
  reference?: string
}

export async function reconcilePendingWalletTransfers() {
  const secret = process.env.PAYSTACK_SECRET_KEY
  if (!secret) throw new Error('Paystack is not configured.')

  const cutoff = new Date(Date.now() - 5 * 60 * 1000)
  const pending = await db.select({
    id: walletTransaction.id,
    reference: walletTransaction.reference,
    walletId: walletTransaction.walletId,
    amount: walletTransaction.amount,
    platformFee: walletTransaction.platformFee,
    payoutAmount: walletTransaction.payoutAmount,
  }).from(walletTransaction).where(and(
    eq(walletTransaction.status, 'PENDING'),
    inArray(walletTransaction.type, ['WITHDRAWAL', 'PRIZE_WITHDRAWAL']),
    lt(walletTransaction.createdAt, cutoff),
  )).limit(100)

  let successful = 0
  let failed = 0
  let stillPending = 0
  let invalid = 0

  for (const item of pending) {
    try {
      const response = await fetch(paystackApiUrl(`/transfer/verify/${encodeURIComponent(item.reference)}`), {
        headers: { Authorization: `Bearer ${secret}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(12_000),
      })
      if (!response.ok) {
        stillPending += 1
        continue
      }
      const body = await response.json() as { status?: boolean; data?: TransferVerification }
      const data = body.data
      if (!body.status || !data || data.reference !== item.reference || data.currency?.toUpperCase() !== 'NGN' ||
        !paystackAmountMatches(data.amount, Number(item.payoutAmount))) {
        invalid += 1
        continue
      }

      const state = data.status?.toLowerCase()
      if (state !== 'success' && state !== 'failed' && state !== 'reversed') {
        stillPending += 1
        continue
      }

      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM public.wallet_account WHERE id = ${item.walletId} FOR UPDATE`)
        const [updated] = await tx.update(walletTransaction)
          .set({ status: state === 'success' ? 'SUCCESS' : state === 'reversed' ? 'REVERSED' : 'FAILED', updatedAt: new Date() })
          .where(and(eq(walletTransaction.id, item.id), eq(walletTransaction.status, 'PENDING')))
          .returning({ id: walletTransaction.id })
        if (!updated || state === 'success') return

        const refund = Math.abs(Number(item.amount)) + Number(item.platformFee)
        await tx.update(walletAccount)
          .set({ balance: sql`${walletAccount.balance} + ${refund.toFixed(2)}`, updatedAt: new Date() })
          .where(eq(walletAccount.id, item.walletId))
      })
      if (state === 'success') successful += 1
      else failed += 1
    } catch (error) {
      stillPending += 1
      console.error('Paystack transfer reconciliation failed for a wallet transfer.', { reference: item.reference, error })
    }
  }

  return { checked: pending.length, successful, failed, stillPending, invalid }
}
