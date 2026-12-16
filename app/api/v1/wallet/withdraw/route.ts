import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { and, eq, sql } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { walletAccount, walletBankAccount, walletSecurity, walletTransaction } from '@/lib/db/schema'
import { notifyWalletPinLockout } from '@/lib/wallet/notifications'
import { getOrCreateWallet, getPaystackSecret, getWalletContext, hasSameOrigin } from '@/lib/wallet/server'
import { paystackApiUrl } from '@/lib/payments/paystack-url'

const schema = z.object({
  amount: z.number().int().min(1).max(100_000_000),
  pin: z.string().regex(/^\d{6}$/),
})

const PROCESSING_FEE = 30
const MINIMUM_WITHDRAWAL = 1000
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

async function refundFailedTransfer(walletId: string, reference: string, total: number) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM public.wallet_account WHERE id = ${walletId} FOR UPDATE`)
    const [failed] = await tx.update(walletTransaction)
      .set({ status: 'FAILED', updatedAt: new Date() })
      .where(and(
        eq(walletTransaction.reference, reference),
        eq(walletTransaction.status, 'PENDING'),
      ))
      .returning({ id: walletTransaction.id })
    // A webhook or the reconciliation job may have finalized the payout while
    // the transfer request was in flight. Refund only when this call wins the
    // pending -> failed transition, so concurrent finalizers cannot double-credit.
    if (!failed) return
    await tx.update(walletAccount)
      .set({
        balance: sql`${walletAccount.balance} + ${total.toFixed(2)}`,
        updatedAt: new Date(),
      })
      .where(eq(walletAccount.id, walletId))
  })
}

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  }

  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Enter a valid withdrawal amount and PIN.' }, { status: 400 })
  }
  const reference = request.headers.get('x-idempotency-key') || ''
  if (!UUID_PATTERN.test(reference)) {
    return NextResponse.json({ error: 'A valid X-Idempotency-Key UUID is required.' }, { status: 400 })
  }
  if (parsed.data.amount < MINIMUM_WITHDRAWAL) {
    return NextResponse.json({ error: 'Minimum withdrawal is NGN 1,000.' }, { status: 400 })
  }

  try {
    const context = await getWalletContext()
    if (!['TEACHER', 'SCHOOL_ADMIN', 'STUDENT'].includes(context.role)) {
      return NextResponse.json({ error: 'Your role is not permitted to withdraw wallet funds.' }, { status: 403 })
    }

    const [existing] = await db.select({ id: walletTransaction.id })
      .from(walletTransaction)
      .where(eq(walletTransaction.reference, reference))
      .limit(1)
    if (existing) return NextResponse.json({ error: 'This withdrawal request has already been processed.' }, { status: 409 })

    const wallet = await getOrCreateWallet(context)
    if (wallet.schoolId !== context.schoolId) {
      return NextResponse.json({ error: 'Wallet does not belong to the active school.' }, { status: 403 })
    }
    const [bankAccount] = await db.select()
      .from(walletBankAccount)
      .where(and(eq(walletBankAccount.userId, context.userId), eq(walletBankAccount.isActive, true)))
      .limit(1)
    if (!bankAccount) {
      return NextResponse.json({ error: 'Add and verify a bank account before withdrawing.' }, { status: 400 })
    }

    const secret = getPaystackSecret()
    let manuallyLocked = false
    let temporarilyLocked = false
    let incorrectPinAttempt = false
    let pinValid = false
    let securityMissing = false
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT user_id FROM public.wallet_security WHERE user_id = ${context.userId} FOR UPDATE`)
      const [security] = await tx.select().from(walletSecurity)
        .where(eq(walletSecurity.userId, context.userId))
        .limit(1)
      if (!security?.pinHash) {
        securityMissing = true
        return
      }
      const now = new Date()
      if (security.isWalletLocked) {
        manuallyLocked = true
        return
      }
      if (security.pinLockedUntil && security.pinLockedUntil > now) {
        temporarilyLocked = true
        return
      }
      pinValid = await bcrypt.compare(parsed.data.pin, security.pinHash)
      if (pinValid) {
        await tx.update(walletSecurity).set({ pinAttempts: 0, pinLockedUntil: null, updatedAt: now })
          .where(eq(walletSecurity.userId, context.userId))
        return
      }

      incorrectPinAttempt = true
      const attempts = security.pinAttempts + 1
      temporarilyLocked = attempts >= 3
      await tx.update(walletSecurity).set({
        pinAttempts: temporarilyLocked ? 0 : attempts,
        pinLockedUntil: temporarilyLocked ? new Date(now.getTime() + 15 * 60 * 1000) : null,
        updatedAt: now,
      }).where(eq(walletSecurity.userId, context.userId))
    })

    if (securityMissing) {
      return NextResponse.json({ error: 'Set a withdrawal PIN before making a withdrawal.' }, { status: 403 })
    }
    if (manuallyLocked) {
      return NextResponse.json({ error: 'Wallet is locked. Use the secure wallet unlock flow.' }, { status: 403 })
    }
    if (!pinValid) {
      if (temporarilyLocked) {
        if (incorrectPinAttempt) {
          try {
            await notifyWalletPinLockout(context)
          } catch (error) {
            console.error('Wallet PIN lockout notification could not be completed.', error)
          }
        }
        return NextResponse.json({
          error: 'Your account has been temporarily locked for 15 minutes due to multiple incorrect PIN attempts.',
        }, { status: 429 })
      }
      return NextResponse.json({ error: 'Incorrect PIN.' }, { status: 401 })
    }
    const amount = parsed.data.amount
    const total = amount + PROCESSING_FEE
    const transactionId = randomUUID()
    await db.transaction(async (tx) => {
      const [duplicate] = await tx.select({ id: walletTransaction.id })
        .from(walletTransaction)
        .where(eq(walletTransaction.reference, reference))
        .limit(1)
      if (duplicate) throw new Error('DUPLICATE_WITHDRAWAL')

      await tx.execute(sql`
        SELECT id FROM public.wallet_account
        WHERE id = ${wallet.id} AND school_id = ${context.schoolId}
        FOR UPDATE
      `)
      const [currentWallet] = await tx.select().from(walletAccount)
        .where(and(eq(walletAccount.id, wallet.id), eq(walletAccount.schoolId, context.schoolId!)))
        .limit(1)
      if (!currentWallet) throw new Error('WALLET_NOT_FOUND')

      if (context.role === 'STUDENT') {
        const [prizeResult] = await tx.select({
          balance: sql<string>`coalesce(sum(case
            when ${walletTransaction.type} = 'PRIZE_AWARD' and ${walletTransaction.status} = 'SUCCESS' then ${walletTransaction.amount}
            when ${walletTransaction.type} = 'PRIZE_WITHDRAWAL' and ${walletTransaction.status} in ('PENDING', 'SUCCESS') then ${walletTransaction.amount}
            else 0
          end), 0)`,
        }).from(walletTransaction).where(eq(walletTransaction.walletId, wallet.id))
        if (Number(prizeResult?.balance || 0) < amount) {
          throw new Error('INSUFFICIENT_PRIZE_BALANCE')
        }
      }

      if (Number(currentWallet.balance) < total) throw new Error('INSUFFICIENT_FUNDS')

      await tx.update(walletAccount)
        .set({
          balance: sql`${walletAccount.balance} - ${total.toFixed(2)}`,
          updatedAt: new Date(),
        })
        .where(eq(walletAccount.id, wallet.id))
      await tx.insert(walletTransaction).values({
        id: transactionId,
        reference,
        walletId: wallet.id,
        schoolId: context.schoolId!,
        userId: context.userId,
        type: context.role === 'STUDENT' ? 'PRIZE_WITHDRAWAL' : 'WITHDRAWAL',
        status: 'PENDING',
        amount: (-amount).toFixed(2),
        platformFee: PROCESSING_FEE.toFixed(2),
        payoutAmount: amount.toFixed(2),
        metadata: { currency: 'NGN' },
      })
    })

    let payoutStatus = 'PENDING'
    try {
      const response = await fetch(paystackApiUrl('/transfer'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source: 'balance',
          amount: amount * 100,
          recipient: bankAccount.recipientCode,
          reason: `EL Learners wallet withdrawal (${context.role})`,
          reference,
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      })
      const result = await response.json() as {
        status?: boolean
        message?: string
      data?: { status?: string; transfer_code?: string }
      }
      if (!response.ok || !result.status) {
        // A provider-side 5xx can happen after the transfer was accepted. Keep
        // the debit reserved and let /transfer/verify reconcile it instead of
        // making the same funds available for a second payout.
        if (response.status >= 500) {
          console.error('Paystack returned an uncertain wallet transfer response; funds remain reserved for reconciliation.', {
            reference,
            status: response.status,
          })
          return NextResponse.json({
            success: true,
            reference,
            status: 'PENDING',
            message: 'Payout status is being confirmed. The reserved funds will remain unavailable until confirmation.',
          }, { status: 202 })
        }
        await refundFailedTransfer(wallet.id, reference, total)
        return NextResponse.json({ error: result.message || 'Payout could not be completed; wallet funds were restored.' }, { status: 502 })
      }
      const transferStatus = result.data?.status?.toUpperCase()
      if (transferStatus === 'FAILED' || transferStatus === 'REVERSED') {
        await refundFailedTransfer(wallet.id, reference, total)
        return NextResponse.json({ error: 'Paystack declined the payout; wallet funds were restored.' }, { status: 502 })
      }
      payoutStatus = transferStatus === 'SUCCESS' ? 'SUCCESS' : 'PENDING'
      const [finalized] = await db.update(walletTransaction)
        .set({
          status: payoutStatus,
          metadata: { currency: 'NGN', transferCode: result.data?.transfer_code || null },
          updatedAt: new Date(),
        })
        .where(and(
          eq(walletTransaction.reference, reference),
          eq(walletTransaction.status, 'PENDING'),
        ))
        .returning({ status: walletTransaction.status })
      if (!finalized) {
        const current = await db.query.walletTransaction.findFirst({
          where: eq(walletTransaction.reference, reference),
          columns: { status: true },
        })
        if (current) payoutStatus = current.status
      }
    } catch (error) {
      console.error('Paystack wallet transfer outcome is uncertain; funds remain reserved for reconciliation.', error)
      return NextResponse.json({
        success: true,
        reference,
        status: 'PENDING',
        message: 'Payout status is being confirmed. The reserved funds will remain unavailable until confirmation.',
      }, { status: 202 })
    }

    if (payoutStatus === 'FAILED' || payoutStatus === 'REVERSED') {
      return NextResponse.json({
        success: false,
        reference,
        status: payoutStatus,
        message: 'Paystack finalized this payout as unsuccessful; the wallet has been restored.',
      }, { status: 502 })
    }

    return NextResponse.json({
      success: true,
      reference,
      status: payoutStatus,
      amount,
      fee: PROCESSING_FEE,
      totalDeducted: total,
    }, { status: 201 })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in before withdrawing wallet funds.' }, { status: 401 })
    }
    if (error instanceof Error && error.message === 'DUPLICATE_WITHDRAWAL') {
      return NextResponse.json({ error: 'This withdrawal request has already been processed.' }, { status: 409 })
    }
    if (error instanceof Error && error.message === 'INSUFFICIENT_FUNDS') {
      return NextResponse.json({ error: 'Insufficient funds for the withdrawal amount and processing fee.' }, { status: 400 })
    }
    if (error instanceof Error && error.message === 'INSUFFICIENT_PRIZE_BALANCE') {
      return NextResponse.json({ error: 'Insufficient prize balance.' }, { status: 400 })
    }
    if (error instanceof Error && error.message === 'WALLET_NOT_FOUND') {
      return NextResponse.json({ error: 'Wallet does not belong to the active school.' }, { status: 403 })
    }
    if (error instanceof Error && error.message.includes('not configured')) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    console.error('Wallet withdrawal request failed.', error)
    return NextResponse.json({ error: 'Withdrawal could not be processed.' }, { status: 500 })
  }
}
