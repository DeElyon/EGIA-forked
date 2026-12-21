import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/lib/db'
import { walletSecurity } from '@/lib/db/schema'
import { verifyWalletOtp } from '@/lib/wallet/otp'
import { getWalletContext, hasSameOrigin } from '@/lib/wallet/server'
import { safeErrorMessage } from '@/lib/user-facing-error'

const schema = z.object({ otp: z.string().regex(/^\d{6}$/) })

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter the six-digit verification code.' }, { status: 400 })

  try {
    const context = await getWalletContext()
    await verifyWalletOtp(context.email, parsed.data.otp, 'WALLET_UNLOCK')
    const [updated] = await db.update(walletSecurity).set({
      isWalletLocked: false,
      pinAttempts: 0,
      pinLockedUntil: null,
      updatedAt: new Date(),
    }).where(eq(walletSecurity.userId, context.userId)).returning({ userId: walletSecurity.userId })
    if (!updated) return NextResponse.json({ error: 'Wallet security is not set up for this account.' }, { status: 404 })
    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in to unlock your wallet.' }, { status: 401 })
    const message = safeErrorMessage(error, 'Your wallet could not be unlocked. Please try again.')
    return NextResponse.json({ error: message }, { status: message.startsWith('Verification') ? 400 : 500 })
  }
}
