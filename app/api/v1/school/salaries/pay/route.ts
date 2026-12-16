import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { teacher, user, walletAccount } from '@/lib/db/schema'
import { notifyWalletEvent } from '@/lib/wallet/notifications'
import { getOrCreateWallet, getWalletContext, hasSameOrigin } from '@/lib/wallet/server'
import { transferWalletBalance } from '@/lib/wallet/transfers'

const schema = z.object({
  teacherId: z.string().min(1).max(128),
  amount: z.number().positive().max(100_000_000),
})
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose a teacher and enter a valid salary amount.' }, { status: 400 })
  const reference = request.headers.get('x-idempotency-key') || ''
  if (!UUID_PATTERN.test(reference)) return NextResponse.json({ error: 'A valid X-Idempotency-Key UUID is required.' }, { status: 400 })

  try {
    const context = await getWalletContext()
    if (context.role !== 'SCHOOL_ADMIN' || !context.schoolId) {
      return NextResponse.json({ error: 'Only a School Admin can transfer teacher salary.' }, { status: 403 })
    }

    const recipient = await db.query.teacher.findFirst({
      where: and(eq(teacher.id, parsed.data.teacherId), eq(teacher.schoolId, context.schoolId)),
      columns: { id: true, userId: true, schoolId: true, firstName: true, lastName: true },
    })
    if (!recipient || recipient.schoolId !== context.schoolId) {
      return NextResponse.json({ error: 'Teacher not found in your school.' }, { status: 403 })
    }
    const recipientUser = await db.query.user.findFirst({
      where: eq(user.id, recipient.userId),
      columns: { id: true, email: true },
    })
    if (!recipientUser) return NextResponse.json({ error: 'Teacher account could not be found.' }, { status: 400 })

    const schoolWallet = await getOrCreateWallet(context)
    if (schoolWallet.accountType !== 'SCHOOL' || schoolWallet.schoolId !== context.schoolId) {
      return NextResponse.json({ error: 'School wallet does not match your active school.' }, { status: 403 })
    }
    await db.insert(walletAccount).values({
      id: randomUUID(),
      accountType: 'USER',
      userId: recipient.userId,
      schoolId: context.schoolId,
    }).onConflictDoNothing()
    const teacherWallet = await db.query.walletAccount.findFirst({
      where: and(eq(walletAccount.userId, recipient.userId), eq(walletAccount.accountType, 'USER')),
    })
    if (!teacherWallet || teacherWallet.schoolId !== context.schoolId) {
      return NextResponse.json({ error: 'Teacher wallet does not belong to your school.' }, { status: 403 })
    }

    await transferWalletBalance({
      reference,
      sourceWalletId: schoolWallet.id,
      destinationWalletId: teacherWallet.id,
      schoolId: context.schoolId,
      amount: parsed.data.amount,
      type: 'SALARY_TRANSFER',
      actorUserId: context.userId,
      counterpartyUserId: recipient.userId,
      metadata: { teacherId: recipient.id },
    })

    const message = `${formatCurrency(parsed.data.amount)} salary was credited to your wallet.`
    await notifyWalletEvent({
      schoolId: context.schoolId,
      recipients: [
        { userId: recipient.userId, email: recipientUser.email, name: `${recipient.firstName} ${recipient.lastName}` },
        { userId: context.userId, email: context.email, name: context.name },
      ],
      title: 'Salary received',
      message,
      type: 'WALLET_SALARY',
      link: '/dashboard/teacher/wallet',
      reference,
    })
    return NextResponse.json({ success: true, reference, amount: parsed.data.amount }, { status: 201 })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in as a School Admin.' }, { status: 401 })
    if (error instanceof Error && error.message === 'DUPLICATE_WALLET_TRANSFER') return NextResponse.json({ error: 'This transfer has already been processed.' }, { status: 409 })
    if (error instanceof Error && error.message === 'INSUFFICIENT_WALLET_BALANCE') return NextResponse.json({ error: 'School wallet has insufficient funds.' }, { status: 400 })
    if (error instanceof Error && error.message === 'WALLET_SCHOOL_SCOPE') return NextResponse.json({ error: 'Transfer wallets must belong to the same school.' }, { status: 403 })
    console.error('Teacher salary transfer failed.', error)
    return NextResponse.json({ error: 'Teacher salary transfer could not be completed.' }, { status: 500 })
  }
}

function formatCurrency(amount: number) {
  return `NGN ${amount.toLocaleString('en-NG', { minimumFractionDigits: 2 })}`
}
