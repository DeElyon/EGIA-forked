import { randomUUID } from 'node:crypto'
import { and, eq, or } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import {
  feeStructure,
  parent,
  student,
  user,
  userRole,
} from '@/lib/db/schema'
import { notifyWalletEvent } from '@/lib/wallet/notifications'
import { getOrCreateSchoolWallet, getOrCreateWallet, getWalletContext, hasSameOrigin } from '@/lib/wallet/server'
import { transferWalletBalance } from '@/lib/wallet/transfers'

const schema = z.object({
  studentId: z.string().min(1).max(128),
  feeType: z.string().trim().min(1).max(120),
})
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose a linked student and an active school fee.' }, { status: 400 })
  const reference = request.headers.get('x-idempotency-key') || ''
  if (!UUID_PATTERN.test(reference)) return NextResponse.json({ error: 'A valid X-Idempotency-Key UUID is required.' }, { status: 400 })

  try {
    const context = await getWalletContext()
    if (context.role !== 'PARENT') return NextResponse.json({ error: 'Only a parent can pay school fees from a personal wallet.' }, { status: 403 })
    const parentProfile = await db.query.parent.findFirst({
      where: eq(parent.userId, context.userId),
      columns: { id: true },
    })
    if (!parentProfile) return NextResponse.json({ error: 'Parent profile not found.' }, { status: 403 })

    const child = await db.query.student.findFirst({
      where: and(eq(student.id, parsed.data.studentId), eq(student.parentId, parentProfile.id)),
    })
    if (!child || !child.schoolId || child.schoolId !== context.schoolId) {
      return NextResponse.json({ error: 'Student is not linked to this parent in the active school.' }, { status: 403 })
    }

    const feeRows = await db.query.feeStructure.findMany({
      where: and(
        eq(feeStructure.schoolId, child.schoolId),
        eq(feeStructure.class, child.class),
        eq(feeStructure.isActive, true),
        eq(feeStructure.feeType, parsed.data.feeType),
      ),
    })
    const fee = feeRows.find((candidate) => candidate.department === child.department) ||
      feeRows.find((candidate) => !candidate.department)
    if (!fee) return NextResponse.json({ error: 'This fee is not active for the student’s class and department.' }, { status: 400 })

    const amount = Number(fee.amount)
    const parentWallet = await getOrCreateWallet(context)
    const schoolWallet = await getOrCreateSchoolWallet(child.schoolId)
    if (parentWallet.schoolId !== child.schoolId || schoolWallet.schoolId !== child.schoolId) {
      return NextResponse.json({ error: 'Payment wallets do not belong to the student’s school.' }, { status: 403 })
    }

    await transferWalletBalance({
      reference,
      sourceWalletId: parentWallet.id,
      destinationWalletId: schoolWallet.id,
      schoolId: child.schoolId,
      amount,
      type: 'SCHOOL_FEES_PAYMENT',
      actorUserId: context.userId,
      counterpartyUserId: context.userId,
      metadata: { studentId: child.id, feeType: fee.feeType },
      paymentRecord: {
        id: randomUUID(),
        schoolId: child.schoolId,
        studentId: child.id,
        parentId: parentProfile.id,
        termId: child.termId,
        amount: amount.toFixed(2),
        feeType: fee.feeType,
        paymentMethod: 'WALLET',
        transactionReference: reference,
        status: 'success',
        paymentDate: new Date(),
        paidAt: new Date(),
        description: `Wallet payment for ${fee.feeType}`,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      ledgerRecord: {
        id: randomUUID(),
        schoolId: child.schoolId,
        userId: context.userId,
        studentId: child.id,
        type: 'FEE_PAYMENT',
        direction: 'IN',
        amount: amount.toFixed(2),
        currency: 'NGN',
        reference,
        gateway: 'WALLET',
        status: 'SUCCESS',
        description: `${fee.feeType} paid from parent wallet`,
        metadata: { studentId: child.id, parentId: parentProfile.id },
      },
      registrationStudentId: fee.feeType.toLowerCase().includes('registration') ? child.id : undefined,
    })

    const adminRecipients = await db.select({ userId: userRole.userId, email: user.email, name: user.name })
      .from(userRole)
      .innerJoin(user, eq(user.id, userRole.userId))
      .where(and(
        eq(user.schoolId, child.schoolId),
        or(eq(userRole.role, 'SCHOOL_ADMIN'), eq(userRole.role, 'ADMIN')),
      ))
    const recipients = [
      { userId: context.userId, email: context.email, name: context.name },
      ...(child.userId ? [{
        userId: child.userId,
        email: null,
        name: `${child.firstName} ${child.lastName}`,
      }] : []),
      ...adminRecipients,
    ]
    await notifyWalletEvent({
      schoolId: child.schoolId,
      recipients,
      title: 'School fee paid',
      message: `${formatCurrency(amount)} for ${fee.feeType} was paid for ${child.firstName} ${child.lastName}.`,
      type: 'WALLET_FEE_PAYMENT',
      link: '/dashboard/parent/wallet',
      reference,
    })
    return NextResponse.json({ success: true, reference, amount, feeType: fee.feeType }, { status: 201 })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in as a parent.' }, { status: 401 })
    if (error instanceof Error && error.message === 'DUPLICATE_WALLET_TRANSFER') return NextResponse.json({ error: 'This fee payment has already been processed.' }, { status: 409 })
    if (error instanceof Error && error.message === 'INSUFFICIENT_WALLET_BALANCE') return NextResponse.json({ error: 'Insufficient wallet funds for this fee.' }, { status: 400 })
    if (error instanceof Error && error.message === 'WALLET_SCHOOL_SCOPE') return NextResponse.json({ error: 'Cross-school wallet payments are forbidden.' }, { status: 403 })
    console.error('Parent wallet fee payment failed.', error)
    return NextResponse.json({ error: 'School fee payment could not be completed.' }, { status: 500 })
  }
}

function formatCurrency(amount: number) {
  return `NGN ${amount.toLocaleString('en-NG', { minimumFractionDigits: 2 })}`
}
