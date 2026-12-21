import bcrypt from 'bcryptjs'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { walletSecurity } from '@/lib/db/schema'
import { verifyWalletOtp } from '@/lib/wallet/otp'
import { getWalletContext, hasSameOrigin } from '@/lib/wallet/server'
import { safeErrorMessage } from '@/lib/user-facing-error'

const schema = z.object({
  otp: z.string().regex(/^\d{6}$/),
  pin: z.string().regex(/^\d{6}$/),
})

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter the six-digit verification code and a six-digit PIN.' }, { status: 400 })

  try {
    const context = await getWalletContext()
    await verifyWalletOtp(context.email, parsed.data.otp, 'WALLET_PIN_RESET')
    const pinHash = await bcrypt.hash(parsed.data.pin, 12)
    await db.insert(walletSecurity).values({
      userId: context.userId,
      pinHash,
      pinAttempts: 0,
      pinLockedUntil: null,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: walletSecurity.userId,
      set: { pinHash, pinAttempts: 0, pinLockedUntil: null, updatedAt: new Date() },
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in to reset your wallet PIN.' }, { status: 401 })
    const message = safeErrorMessage(error, 'Your wallet PIN could not be reset. Please try again.')
    return NextResponse.json({ error: message }, { status: message.startsWith('Verification') ? 400 : 500 })
  }
}
