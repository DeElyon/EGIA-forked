import { rateLimit } from '@/lib/rate-limit'
import { generateOtp, storeOtp, verifyOtp } from '@/lib/otp'
import { sendOtpEmail } from '@/lib/mailer'
import { sendFCMOtp } from '@/lib/services/notifications'

export type WalletOtpPurpose = 'WALLET_UNLOCK' | 'WALLET_PIN_RESET' | 'WALLET_BANK_CHANGE'

export async function sendWalletOtp(userId: string, email: string, purpose: WalletOtpPurpose) {
  const limit = rateLimit(`wallet-otp:${purpose}:${userId}`, 3, 15 * 60)
  if (!limit.allowed) throw new Error('Too many verification codes requested. Try again later.')
  const otp = generateOtp()
  await storeOtp(email, otp, purpose)
  try {
    await sendOtpEmail(email, otp)
  } catch (emailError) {
    console.warn('Wallet OTP email delivery failed; trying push.', emailError)
    const push = await sendFCMOtp({
      userId,
      otpCode: otp,
      type: purpose,
      title: 'Your EL Learners wallet verification code',
    })
    if (!push.sent) throw emailError
  }
}

export async function verifyWalletOtp(email: string, otp: string, purpose: WalletOtpPurpose) {
  const result = await verifyOtp(email, otp, purpose)
  if (!result.ok) throw new Error('Verification code is invalid or expired.')
}
