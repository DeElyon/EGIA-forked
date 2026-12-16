import { randomUUID } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { parent, student, user, userRole, walletAccount, walletTransaction } from '@/lib/db/schema'
import { notifyWalletEvent } from '@/lib/wallet/notifications'
import { getOrCreateUserWallet, getWalletContext, hasSameOrigin } from '@/lib/wallet/server'

const schema = z.object({
  studentId: z.string().min(1).max(128),
  amount: z.number().positive().max(100_000_000),
  reason: z.string().trim().min(1).max(500),
})
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose a student and enter a valid prize amount and reason.' }, { status: 400 })
  const reference = request.headers.get('x-idempotency-key') || ''
  if (!UUID_PATTERN.test(reference)) return NextResponse.json({ error: 'A valid X-Idempotency-Key UUID is required.' }, { status: 400 })

  try {
    const actor = await getWalletContext()
    if (actor.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Only a Super Admin can grant prizes.' }, { status: 403 })
    const target = await db.query.student.findFirst({ where: eq(student.id, parsed.data.studentId) })
    if (!target?.schoolId || !target.userId) return NextResponse.json({ error: 'Student or student login account could not be found.' }, { status: 400 })
    const wallet = await getOrCreateUserWallet(target.userId, target.schoolId)
    const [existing] = await db.select({ id: walletTransaction.id }).from(walletTransaction)
      .where(eq(walletTransaction.reference, reference)).limit(1)
    if (existing) return NextResponse.json({ error: 'This prize has already been processed.' }, { status: 409 })

    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM public.wallet_account WHERE id = ${wallet.id} AND user_id = ${target.userId} AND school_id = ${target.schoolId} FOR UPDATE`)
      const [current] = await tx.select({ id: walletAccount.id }).from(walletAccount)
        .where(and(
          eq(walletAccount.id, wallet.id),
          eq(walletAccount.userId, target.userId!),
          eq(walletAccount.schoolId, target.schoolId!),
        )).limit(1)
      if (!current) throw new Error('WALLET_USER_SCOPE')
      await tx.update(walletAccount).set({
        balance: sql`${walletAccount.balance} + ${parsed.data.amount.toFixed(2)}`,
        updatedAt: new Date(),
      }).where(eq(walletAccount.id, wallet.id))
      await tx.insert(walletTransaction).values({
        id: randomUUID(),
        reference,
        walletId: wallet.id,
        schoolId: target.schoolId!,
        userId: target.userId!,
        type: 'PRIZE_AWARD',
        status: 'SUCCESS',
        amount: parsed.data.amount.toFixed(2),
        beneficiaryStudentId: target.id,
        metadata: { reason: parsed.data.reason, source: 'SUPER_ADMIN', grantedByUserId: actor.userId },
      })
    })

    const recipients: Array<{ userId: string; email?: string | null; name?: string | null }> = []
    const studentUser = await db.query.user.findFirst({
      where: eq(user.id, target.userId),
      columns: { id: true, email: true, name: true },
    })
    if (studentUser) recipients.push({ userId: studentUser.id, email: studentUser.email, name: studentUser.name })
    if (target.parentId) {
      const parentRecord = await db.query.parent.findFirst({
        where: and(eq(parent.id, target.parentId), eq(parent.schoolId, target.schoolId)),
        columns: { userId: true },
      })
      if (parentRecord) {
        const parentUser = await db.query.user.findFirst({
          where: eq(user.id, parentRecord.userId),
          columns: { id: true, email: true, name: true },
        })
        if (parentUser) recipients.push({ userId: parentUser.id, email: parentUser.email, name: parentUser.name })
      }
    }
    const admins = await db.select({ userId: userRole.userId, email: user.email, name: user.name })
      .from(userRole).innerJoin(user, eq(user.id, userRole.userId))
      .where(and(
        eq(user.schoolId, target.schoolId),
        sql`${userRole.role} IN ('ADMIN', 'SCHOOL_ADMIN')`,
      ))
    recipients.push(...admins)
    await notifyWalletEvent({
      schoolId: target.schoolId,
      recipients,
      title: 'Prize awarded',
      message: `${formatCurrency(parsed.data.amount)} prize credited to ${target.firstName} ${target.lastName}'s wallet.`,
      type: 'WALLET_PRIZE',
      link: '/dashboard/student/wallet',
      reference,
    })
    return NextResponse.json({ success: true, reference, amount: parsed.data.amount }, { status: 201 })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in as a Super Admin.' }, { status: 401 })
    if (error instanceof Error && error.message === 'WALLET_USER_SCOPE') return NextResponse.json({ error: 'Prize wallet does not belong to the target student.' }, { status: 403 })
    console.error('Prize grant failed.', error)
    return NextResponse.json({ error: 'Prize could not be granted.' }, { status: 500 })
  }
}

function formatCurrency(amount: number) {
  return `NGN ${amount.toLocaleString('en-NG', { minimumFractionDigits: 2 })}`
}
