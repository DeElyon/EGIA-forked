import { randomUUID } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { payment, student, transactionLedger, walletAccount, walletTransaction } from '@/lib/db/schema'

export async function transferWalletBalance(input: {
  reference: string
  sourceWalletId: string
  destinationWalletId: string
  schoolId: string
  amount: number
  type: string
  actorUserId: string
  counterpartyUserId: string
  metadata?: Record<string, unknown>
  paymentRecord?: typeof payment.$inferInsert
  ledgerRecord?: typeof transactionLedger.$inferInsert
  registrationStudentId?: string
}) {
  if (!Number.isFinite(input.amount) || input.amount <= 0 || Math.round(input.amount * 100) !== input.amount * 100) {
    throw new Error('INVALID_TRANSFER_AMOUNT')
  }
  if (input.sourceWalletId === input.destinationWalletId) throw new Error('INVALID_TRANSFER_TARGET')

  const creditReference = `${input.reference}-C`
  const [existing] = await db.select({ id: walletTransaction.id })
    .from(walletTransaction)
    .where(eq(walletTransaction.reference, input.reference))
    .limit(1)
  if (existing) throw new Error('DUPLICATE_WALLET_TRANSFER')

  await db.transaction(async (tx) => {
    const accountIds = [input.sourceWalletId, input.destinationWalletId].sort()
    await tx.execute(sql`
      SELECT id FROM public.wallet_account
      WHERE id IN (${sql.join(accountIds.map((id) => sql`${id}`), sql`, `)})
      ORDER BY id FOR UPDATE
    `)
    const accounts = await tx.select().from(walletAccount)
      .where(and(
        eq(walletAccount.schoolId, input.schoolId),
        sql`${walletAccount.id} IN (${sql.join(accountIds.map((id) => sql`${id}`), sql`, `)})`,
      ))
    const source = accounts.find((account) => account.id === input.sourceWalletId)
    const destination = accounts.find((account) => account.id === input.destinationWalletId)
    if (!source || !destination) throw new Error('WALLET_SCHOOL_SCOPE')
    if (Number(source.balance) < input.amount) throw new Error('INSUFFICIENT_WALLET_BALANCE')

    await tx.update(walletAccount).set({
      balance: sql`${walletAccount.balance} - ${input.amount.toFixed(2)}`,
      updatedAt: new Date(),
    }).where(eq(walletAccount.id, source.id))
    await tx.update(walletAccount).set({
      balance: sql`${walletAccount.balance} + ${input.amount.toFixed(2)}`,
      updatedAt: new Date(),
    }).where(eq(walletAccount.id, destination.id))

    await tx.insert(walletTransaction).values([
      {
        id: randomUUID(),
        reference: input.reference,
        walletId: source.id,
        schoolId: input.schoolId,
        userId: input.actorUserId,
        type: input.type,
        status: 'SUCCESS',
        amount: (-input.amount).toFixed(2),
        counterpartyUserId: input.counterpartyUserId,
        metadata: { ...input.metadata, direction: 'OUT' },
      },
      {
        id: randomUUID(),
        reference: creditReference,
        walletId: destination.id,
        schoolId: input.schoolId,
        userId: input.counterpartyUserId,
        type: input.type,
        status: 'SUCCESS',
        amount: input.amount.toFixed(2),
        counterpartyUserId: input.actorUserId,
        metadata: { ...input.metadata, direction: 'IN' },
      },
    ])
    if (input.paymentRecord) await tx.insert(payment).values(input.paymentRecord)
    if (input.ledgerRecord) await tx.insert(transactionLedger).values(input.ledgerRecord)
    if (input.registrationStudentId) {
      await tx.update(student).set({ registrationStatus: 'ACTIVE', updatedAt: new Date() })
        .where(and(eq(student.id, input.registrationStudentId), eq(student.schoolId, input.schoolId)))
    }
  })
}
