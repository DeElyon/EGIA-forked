import { and, eq, inArray, lt } from 'drizzle-orm'
import { db } from '@/lib/db'
import { walletTransaction } from '@/lib/db/schema'
import { verifyKorapayPayout } from '@/lib/payouts/korapay'
import { finalizePendingWalletTransfer } from '@/lib/wallet/finalize-transfer'

export async function reconcilePendingWalletTransfers() {
  const cutoff = new Date(Date.now() - 5 * 60 * 1000)
  const pending = await db.select({
    reference: walletTransaction.reference,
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
      const data = await verifyKorapayPayout(item.reference)
      if (data.reference !== item.reference) {
        invalid += 1
        continue
      }

      const state = data.status
      if (state !== 'success' && state !== 'failed') {
        stillPending += 1
        continue
      }

      const finalized = await finalizePendingWalletTransfer({
        reference: item.reference,
        status: state,
        amount: data.amount ?? '',
        currency: data.currency || '',
      })
      if (finalized === 'MISMATCH') invalid += 1
      else if (finalized === 'SUCCESS') successful += 1
      else if (finalized === 'FAILED') failed += 1
      else stillPending += 1
    } catch (error) {
      stillPending += 1
      console.error('Korapay transfer reconciliation failed for a wallet transfer.', { reference: item.reference, error })
    }
  }

  return { checked: pending.length, successful, failed, stillPending, invalid }
}
