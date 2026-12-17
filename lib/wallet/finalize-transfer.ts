import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { walletAccount, walletTransaction } from '@/lib/db/schema'

type FinalizeInput = {
  reference: string
  status: 'success' | 'failed'
  amount: number | string
  currency: string
}

export async function finalizePendingWalletTransfer(input: FinalizeInput) {
  const [item] = await db.select({
    id: walletTransaction.id,
    walletId: walletTransaction.walletId,
    status: walletTransaction.status,
    amount: walletTransaction.amount,
    platformFee: walletTransaction.platformFee,
    payoutAmount: walletTransaction.payoutAmount,
  }).from(walletTransaction)
    .where(eq(walletTransaction.reference, input.reference))
    .limit(1)

  if (!item) return 'NOT_FOUND' as const
  if (item.status !== 'PENDING') return 'ALREADY_FINALIZED' as const
  if (input.currency.toUpperCase() !== 'NGN' ||
    !Number.isFinite(Number(input.amount)) ||
    Number(input.amount) !== Number(item.payoutAmount)) {
    return 'MISMATCH' as const
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM public.wallet_account WHERE id = ${item.walletId} FOR UPDATE`)
    const [updated] = await tx.update(walletTransaction)
      .set({
        status: input.status === 'success' ? 'SUCCESS' : 'FAILED',
        updatedAt: new Date(),
      })
      .where(and(
        eq(walletTransaction.id, item.id),
        eq(walletTransaction.status, 'PENDING'),
      ))
      .returning({ id: walletTransaction.id })

    if (!updated) return 'ALREADY_FINALIZED' as const
    if (input.status === 'success') return 'SUCCESS' as const

    const refund = Math.abs(Number(item.amount)) + Number(item.platformFee)
    await tx.update(walletAccount)
      .set({
        balance: sql`${walletAccount.balance} + ${refund.toFixed(2)}`,
        updatedAt: new Date(),
      })
      .where(eq(walletAccount.id, item.walletId))
    return 'FAILED' as const
  })
}
