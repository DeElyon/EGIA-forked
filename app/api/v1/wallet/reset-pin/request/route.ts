import { NextResponse } from 'next/server'
import { getWalletContext, hasSameOrigin } from '@/lib/wallet/server'
import { sendWalletOtp } from '@/lib/wallet/otp'
import { safeErrorMessage } from '@/lib/user-facing-error'

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  try {
    const context = await getWalletContext()
    if (!context.email) return NextResponse.json({ error: 'A verified account email is required.' }, { status: 400 })
    await sendWalletOtp(context.userId, context.email, 'WALLET_PIN_RESET')
    return NextResponse.json({ success: true, message: 'A verification code has been sent to your account email.' })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in to reset your wallet PIN.' }, { status: 401 })
    const message = safeErrorMessage(error, 'Could not send the wallet verification code. Please try again.')
    return NextResponse.json({ error: message }, { status: message.startsWith('Too many') ? 429 : 500 })
  }
}
