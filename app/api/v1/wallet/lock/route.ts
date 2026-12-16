import { createHash } from 'node:crypto'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { walletLockToken, walletSecurity } from '@/lib/db/schema'
import { hasSameOrigin } from '@/lib/wallet/server'

const schema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{40,50}$/) })

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  }
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Wallet lock link is invalid or expired.' }, { status: 400 })

  const tokenHash = createHash('sha256').update(parsed.data.token).digest('hex')
  try {
    const userId = await db.transaction(async (tx) => {
      const [token] = await tx.update(walletLockToken)
        .set({ usedAt: new Date() })
        .where(and(
          eq(walletLockToken.tokenHash, tokenHash),
          isNull(walletLockToken.usedAt),
          gt(walletLockToken.expiresAt, new Date()),
        ))
        .returning({ userId: walletLockToken.userId })
      if (!token) return null

      await tx.insert(walletSecurity).values({
        userId: token.userId,
        isWalletLocked: true,
        updatedAt: new Date(),
      }).onConflictDoUpdate({
        target: walletSecurity.userId,
        set: { isWalletLocked: true, updatedAt: new Date() },
      })
      return token.userId
    })
    if (!userId) return NextResponse.json({ error: 'Wallet lock link is invalid or expired.' }, { status: 400 })
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Wallet lock action failed.', error)
    return NextResponse.json({ error: 'Wallet could not be locked. Contact support immediately.' }, { status: 500 })
  }
}
