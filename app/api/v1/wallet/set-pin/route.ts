import { NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/lib/db'
import { walletSecurity } from '@/lib/db/schema'
import { getWalletContext } from '@/lib/wallet/server'

const schema = z.object({ pin: z.string().regex(/^\d{6}$/, 'PIN must contain exactly six digits.') })

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Enter a valid six-digit PIN.' }, { status: 400 })
  }

  try {
    const context = await getWalletContext()
    const pinHash = await bcrypt.hash(parsed.data.pin, 12)
    const [inserted] = await db.insert(walletSecurity).values({
      userId: context.userId,
      pinHash,
    }).onConflictDoNothing().returning({ userId: walletSecurity.userId })
    if (inserted) return NextResponse.json({ success: true })

    const [updated] = await db.update(walletSecurity)
      .set({ pinHash, updatedAt: new Date() })
      .where(and(eq(walletSecurity.userId, context.userId), isNull(walletSecurity.pinHash)))
      .returning({ userId: walletSecurity.userId })

    if (!updated) {
      return NextResponse.json({ error: 'A withdrawal PIN is already set. Use Forgot PIN to change it.' }, { status: 409 })
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in to manage your wallet PIN.' }, { status: 401 })
    }
    console.error('Wallet PIN setup failed.', error)
    return NextResponse.json({ error: 'Wallet PIN could not be set right now.' }, { status: 500 })
  }
}
