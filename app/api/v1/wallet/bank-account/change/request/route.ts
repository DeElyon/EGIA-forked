import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { walletBankAccount } from '@/lib/db/schema'
import { getWalletContext, hasSameOrigin } from '@/lib/wallet/server'
import { sendWalletOtp } from '@/lib/wallet/otp'
import { safeErrorMessage } from '@/lib/user-facing-error'

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  try {
    const context = await getWalletContext()
    if (!['TEACHER', 'SCHOOL_ADMIN', 'STUDENT'].includes(context.role)) {
      return NextResponse.json({ error: 'This account cannot change a withdrawal destination.' }, { status: 403 })
    }
    const account = await db.query.walletBankAccount.findFirst({ where: eq(walletBankAccount.userId, context.userId) })
    if (!account) return NextResponse.json({ error: 'Add a bank account before requesting a change code.' }, { status: 400 })
    if (!context.email) return NextResponse.json({ error: 'A verified account email is required.' }, { status: 400 })
    await sendWalletOtp(context.userId, context.email, 'WALLET_BANK_CHANGE')
    return NextResponse.json({ success: true, message: 'A bank change verification code was sent to your email.' })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in before changing your bank account.' }, { status: 401 })
    const message = safeErrorMessage(error, 'Could not send the verification code. Please try again.')
    return NextResponse.json({ error: message }, { status: message.startsWith('Too many') ? 429 : 500 })
  }
}
