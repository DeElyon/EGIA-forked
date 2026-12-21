import bcrypt from 'bcryptjs'
import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { nigerianBanks, walletBankAccount, walletSecurity } from '@/lib/db/schema'
import { verifyWalletOtp } from '@/lib/wallet/otp'
import { getPaystackSecret, getWalletContext, hasSameOrigin } from '@/lib/wallet/server'
import { rateLimit } from '@/lib/rate-limit'
import { paystackApiUrl } from '@/lib/payments/paystack-url'
import { encryptWalletAccountNumber } from '@/lib/wallet/account-encryption'
import { safeErrorMessage } from '@/lib/user-facing-error'

const schema = z.object({
  bankCode: z.string().trim().min(1).max(20),
  accountNumber: z.string().trim().regex(/^\d{10}$/, 'Enter a valid 10-digit account number.'),
  resolvedName: z.string().trim().min(2).max(120),
  confirmed: z.literal(true),
  pin: z.string().regex(/^\d{6}$/).optional(),
  otp: z.string().regex(/^\d{6}$/).optional(),
})

type PaystackResponse<T> = {
  status?: boolean
  message?: string
  data?: T
}

async function paystackRequest<T>(url: string, secret: string, body?: Record<string, string>) {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${secret}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store',
  })
  const result = await response.json() as PaystackResponse<T>
  if (!response.ok || !result.status) {
    throw new Error(result.message || 'The bank account could not be verified.')
  }
  return result.data
}

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Enter valid bank details.' }, { status: 400 })
  }

  try {
    const context = await getWalletContext()
    if (!['TEACHER', 'SCHOOL_ADMIN', 'STUDENT'].includes(context.role)) {
      return NextResponse.json({ error: 'This account cannot add a withdrawal destination.' }, { status: 403 })
    }

    const limit = rateLimit(`wallet-bank:${context.userId}`, 5, 60 * 60)
    if (!limit.allowed) return NextResponse.json({ error: 'Too many bank verification attempts. Try again later.' }, { status: 429 })

    const bank = await db.query.nigerianBanks.findFirst({
      where: and(eq(nigerianBanks.code, parsed.data.bankCode), eq(nigerianBanks.isActive, true)),
      columns: { name: true, code: true },
    })
    if (!bank) return NextResponse.json({ error: 'Select a supported bank.' }, { status: 400 })

    const [existingAccount] = await db.select().from(walletBankAccount)
      .where(eq(walletBankAccount.userId, context.userId)).limit(1)
    if (existingAccount) {
      if (!parsed.data.pin || !parsed.data.otp) {
        return NextResponse.json({ error: 'Enter your wallet PIN and email verification code to change your bank account.' }, { status: 400 })
      }
      const [security] = await db.select({ pinHash: walletSecurity.pinHash, isWalletLocked: walletSecurity.isWalletLocked, pinLockedUntil: walletSecurity.pinLockedUntil })
        .from(walletSecurity).where(eq(walletSecurity.userId, context.userId)).limit(1)
      if (!security?.pinHash || security.isWalletLocked || (security.pinLockedUntil && security.pinLockedUntil > new Date())) {
        return NextResponse.json({ error: 'Your wallet security settings do not allow a bank change right now.' }, { status: 403 })
      }
      if (!await bcrypt.compare(parsed.data.pin, security.pinHash)) {
        return NextResponse.json({ error: 'Incorrect wallet PIN.' }, { status: 401 })
      }
      await verifyWalletOtp(context.email, parsed.data.otp, 'WALLET_BANK_CHANGE')
    }

    const secret = getPaystackSecret()
    const query = new URLSearchParams({
      account_number: parsed.data.accountNumber,
      bank_code: bank.code,
    })
    const resolution = await paystackRequest<{ account_name?: string }>(
      `${paystackApiUrl('/bank/resolve')}?${query.toString()}`,
      secret,
    )
    const accountName = resolution?.account_name?.trim()
    if (!accountName) throw new Error('The bank could not confirm the account name.')
    if (accountName.localeCompare(parsed.data.resolvedName, undefined, { sensitivity: 'accent' }) !== 0) {
      return NextResponse.json({ error: 'The resolved account name changed. Verify the account again before saving.' }, { status: 409 })
    }

    const encryptedAccountNumber = encryptWalletAccountNumber(parsed.data.accountNumber)
    await db.insert(walletBankAccount).values({
      userId: context.userId,
      bankCode: bank.code,
      bankName: bank.name,
      encryptedAccountNumber,
      accountNumberLast4: parsed.data.accountNumber.slice(-4),
      accountName,
      recipientCode: null,
      isActive: true,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: walletBankAccount.userId,
      set: {
        bankCode: bank.code,
        bankName: bank.name,
        encryptedAccountNumber,
        accountNumberLast4: parsed.data.accountNumber.slice(-4),
        accountName,
        recipientCode: null,
        isActive: true,
        updatedAt: new Date(),
      },
    })

    return NextResponse.json({
      success: true,
      bankName: bank.name,
      accountName,
      accountNumberLast4: parsed.data.accountNumber.slice(-4),
    })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in to manage your withdrawal account.' }, { status: 401 })
    }
    console.error('Wallet bank account setup failed.', error)
    const message = safeErrorMessage(error, 'Bank details could not be saved. Please try again.')
    const status = message.includes('not configured') ? 503 : 400
    return NextResponse.json({ error: message }, { status })
  }
}
