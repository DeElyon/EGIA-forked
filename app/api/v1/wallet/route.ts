import { and, desc, eq, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { student, walletBankAccount, walletSecurity, walletTransaction } from '@/lib/db/schema'
import { getOrCreateWallet, getWalletContext } from '@/lib/wallet/server'

export async function GET() {
  try {
    const context = await getWalletContext()
    if (context.role === 'SUPER_ADMIN') {
      const wallet = await getOrCreateWallet(context)
      const [security] = await db.select({
        pinHash: walletSecurity.pinHash,
        pinLockedUntil: walletSecurity.pinLockedUntil,
        isWalletLocked: walletSecurity.isWalletLocked,
      }).from(walletSecurity).where(eq(walletSecurity.userId, context.userId)).limit(1)
      const transactions = await db.select({
        id: walletTransaction.id,
        reference: walletTransaction.reference,
        type: walletTransaction.type,
        status: walletTransaction.status,
        amount: walletTransaction.amount,
        paystackFees: walletTransaction.paystackFees,
        amountCharged: walletTransaction.amountCharged,
        amountRequested: walletTransaction.amountRequested,
        platformFee: walletTransaction.platformFee,
        payoutAmount: walletTransaction.payoutAmount,
        counterpartyUserId: walletTransaction.counterpartyUserId,
        beneficiaryStudentId: walletTransaction.beneficiaryStudentId,
        metadata: walletTransaction.metadata,
        createdAt: walletTransaction.createdAt,
      }).from(walletTransaction).where(eq(walletTransaction.walletId, wallet.id))
        .orderBy(desc(walletTransaction.createdAt)).limit(100)
      return NextResponse.json({
        role: context.role,
        walletId: wallet.id,
        studentId: null,
        balance: wallet.balance,
        heldBalance: wallet.heldBalance,
        currency: wallet.currency,
        isWalletLocked: security?.isWalletLocked ?? false,
        pinLockedUntil: security?.pinLockedUntil ?? null,
        hasPin: Boolean(security?.pinHash),
        bankAccount: null,
        scholarshipHeld: '0.00',
        transactions,
      }, { headers: { 'Cache-Control': 'no-store' } })
    }

    const wallet = await getOrCreateWallet(context)
    if (wallet.schoolId !== context.schoolId) {
      return NextResponse.json({ error: 'Wallet does not belong to the active school.' }, { status: 403 })
    }

    const [security] = await db.select({
      pinHash: walletSecurity.pinHash,
      pinLockedUntil: walletSecurity.pinLockedUntil,
      isWalletLocked: walletSecurity.isWalletLocked,
    }).from(walletSecurity).where(eq(walletSecurity.userId, context.userId)).limit(1)
    const [bankAccount] = await db.select({
      bankName: walletBankAccount.bankName,
      accountName: walletBankAccount.accountName,
      accountNumberLast4: walletBankAccount.accountNumberLast4,
      isActive: walletBankAccount.isActive,
    }).from(walletBankAccount).where(eq(walletBankAccount.userId, context.userId)).limit(1)
    const transactions = await db.select({
      id: walletTransaction.id,
      reference: walletTransaction.reference,
      type: walletTransaction.type,
      status: walletTransaction.status,
      amount: walletTransaction.amount,
      paystackFees: walletTransaction.paystackFees,
      amountCharged: walletTransaction.amountCharged,
      amountRequested: walletTransaction.amountRequested,
      platformFee: walletTransaction.platformFee,
      payoutAmount: walletTransaction.payoutAmount,
      counterpartyUserId: walletTransaction.counterpartyUserId,
      beneficiaryStudentId: walletTransaction.beneficiaryStudentId,
      metadata: walletTransaction.metadata,
      createdAt: walletTransaction.createdAt,
    }).from(walletTransaction).where(eq(walletTransaction.walletId, wallet.id))
      .orderBy(desc(walletTransaction.createdAt)).limit(100)

    const studentProfile = context.role === 'STUDENT'
      ? await db.query.student.findFirst({
        where: eq(student.userId, context.userId),
        columns: { id: true },
      })
      : null
    const scholarshipResult = studentProfile
      ? await db.select({ amount: sql<string>`coalesce(sum(${walletTransaction.amount}), 0)` })
        .from(walletTransaction)
        .where(and(
          eq(walletTransaction.beneficiaryStudentId, studentProfile.id),
          eq(walletTransaction.type, 'SCHOLARSHIP_GRANT'),
          eq(walletTransaction.status, 'SUCCESS'),
        ))
      : [{ amount: '0' }]
    const scholarshipTransactions = studentProfile
      ? await db.select({
        id: walletTransaction.id,
        reference: walletTransaction.reference,
        type: walletTransaction.type,
        status: walletTransaction.status,
        amount: walletTransaction.amount,
        paystackFees: walletTransaction.paystackFees,
        amountCharged: walletTransaction.amountCharged,
        amountRequested: walletTransaction.amountRequested,
        platformFee: walletTransaction.platformFee,
        payoutAmount: walletTransaction.payoutAmount,
        counterpartyUserId: walletTransaction.counterpartyUserId,
        beneficiaryStudentId: walletTransaction.beneficiaryStudentId,
        metadata: walletTransaction.metadata,
        createdAt: walletTransaction.createdAt,
      }).from(walletTransaction).where(and(
        eq(walletTransaction.beneficiaryStudentId, studentProfile.id),
        eq(walletTransaction.type, 'SCHOLARSHIP_GRANT'),
        eq(walletTransaction.status, 'SUCCESS'),
      )).orderBy(desc(walletTransaction.createdAt)).limit(100)
      : []

    return NextResponse.json({
      role: context.role,
      walletId: wallet.id,
      studentId: studentProfile?.id || null,
      balance: wallet.balance,
      heldBalance: wallet.heldBalance,
      currency: wallet.currency,
      isWalletLocked: security?.isWalletLocked ?? false,
      pinLockedUntil: security?.pinLockedUntil ?? null,
      hasPin: Boolean(security?.pinHash),
      bankAccount: bankAccount ? {
        bankName: bankAccount.bankName,
        accountName: bankAccount.accountName,
        accountNumberLast4: bankAccount.accountNumberLast4,
        isActive: bankAccount.isActive,
      } : null,
      scholarshipHeld: scholarshipResult[0]?.amount || '0',
      transactions: [...transactions, ...scholarshipTransactions]
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, 100),
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in to view your wallet.' }, { status: 401 })
    }
    console.error('Wallet summary failed.', error)
    return NextResponse.json({ error: 'Wallet summary could not be loaded.' }, { status: 500 })
  }
}
