import { rateLimit } from '@/lib/rate-limit'
import { generateOtp, storeOtp, verifyOtp } from '@/lib/otp'
import { sendOtpEmail } from '@/lib/mailer'

export type WalletOtpPurpose = 'WALLET_UNLOCK' | 'WALLET_PIN_RESET' | 'WALLET_BANK_CHANGE'

export async function sendWalletOtp(userId: string, email: string, purpose: WalletOtpPurpose) {
  const limit = rateLimit(`wallet-otp:${purpose}:${userId}`, 3, 15 * 60)
  if (!limit.allowed) throw new Error('Too many verification codes requested. Try again later.')
  const otp = generateOtp()
  await storeOtp(email, otp, purpose)
  await sendOtpEmail(email, otp)
}

export async function verifyWalletOtp(email: string, otp: string, purpose: WalletOtpPurpose) {
  const result = await verifyOtp(email, otp, purpose)
  if (!result.ok) throw new Error('Verification code is invalid or expired.')
}
