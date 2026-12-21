import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { walletTransaction } from '@/lib/db/schema'
import { getOrCreateWallet, getPaystackSecret, getWalletContext, hasSameOrigin } from '@/lib/wallet/server'
import { estimatePaystackFeeNaira } from '@/lib/wallet/paystack-fees'
import { paystackApiUrl } from '@/lib/payments/paystack-url'
import { safeErrorMessage } from '@/lib/user-facing-error'

const schema = z.object({ amount: z.number().int().min(100).max(10_000_000) })
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid funding amount (minimum NGN 100).' }, { status: 400 })
  const reference = request.headers.get('x-idempotency-key') || ''
  if (!UUID_PATTERN.test(reference)) return NextResponse.json({ error: 'A valid X-Idempotency-Key UUID is required.' }, { status: 400 })

  try {
    const context = await getWalletContext()
    if (!['TEACHER', 'SCHOOL_ADMIN', 'PARENT', 'SUPER_ADMIN'].includes(context.role)) {
      return NextResponse.json({ error: 'Your role cannot fund a wallet.' }, { status: 403 })
    }
    if (!context.email) return NextResponse.json({ error: 'A verified account email is required.' }, { status: 400 })

    const [existing] = await db.select({ id: walletTransaction.id })
      .from(walletTransaction).where(eq(walletTransaction.reference, reference)).limit(1)
    if (existing) return NextResponse.json({ error: 'This wallet funding request has already been processed.' }, { status: 409 })

    const wallet = await getOrCreateWallet(context)
    const feeEstimate = estimatePaystackFeeNaira(parsed.data.amount)
    const secret = getPaystackSecret()
    const [fundingCreated] = await db.insert(walletTransaction).values({
      id: randomUUID(),
      reference,
      walletId: wallet.id,
      schoolId: context.schoolId,
      userId: context.userId,
      type: 'WALLET_FUNDING',
      status: 'PENDING',
      amount: parsed.data.amount.toFixed(2),
      amountRequested: parsed.data.amount.toFixed(2),
      metadata: { paymentMethod: 'PAYSTACK' },
    }).onConflictDoNothing().returning({ id: walletTransaction.id })
    if (!fundingCreated) return NextResponse.json({ error: 'This wallet funding reference has already been used.' }, { status: 409 })

    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_SITE_URL || new URL(request.url).origin
    const callbackPath = context.role === 'SUPER_ADMIN' ? '/dashboard/super-admin/wallet'
      : context.role === 'SCHOOL_ADMIN' ? '/dashboard/admin/wallet'
      : `/dashboard/${context.role.toLowerCase()}/wallet`
    try {
      const response = await fetch(paystackApiUrl('/transaction/initialize'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: context.email,
          // Paystack may add its checkout fee to what the customer pays. Keep
          // the initialized principal equal to the amount credited to the wallet.
          amount: parsed.data.amount * 100,
          currency: 'NGN',
          reference,
          callback_url: `${baseUrl.replace(/\/$/, '')}${callbackPath}`,
          metadata: {
            purpose: 'WALLET_FUNDING',
            userId: context.userId,
            walletId: wallet.id,
            schoolId: context.schoolId,
            amountRequested: parsed.data.amount,
            estimatedPaystackFees: feeEstimate,
            estimatedAmountCharged: parsed.data.amount + feeEstimate,
          },
        }),
        cache: 'no-store',
      })
      const responseText = await response.text()
      let result: { status?: boolean; message?: string; data?: { authorization_url?: string } }
      try {
        result = responseText.trim() ? JSON.parse(responseText) : {}
      } catch {
        result = {}
      }
      if (!response.ok || !result.status || !result.data?.authorization_url) {
        await db.update(walletTransaction).set({ status: 'FAILED', updatedAt: new Date() })
          .where(eq(walletTransaction.reference, reference))
        return NextResponse.json({ error: result.message || 'Wallet funding could not be initialized.' }, { status: 502 })
      }
      return NextResponse.json({
        success: true,
        authorizationUrl: result.data.authorization_url,
        checkoutUrl: result.data.authorization_url,
        reference,
        amountRequested: parsed.data.amount,
        estimatedPaystackFees: feeEstimate,
        estimatedAmountCharged: parsed.data.amount + feeEstimate,
      }, { status: 201 })
    } catch (error) {
      await db.update(walletTransaction).set({ status: 'FAILED', updatedAt: new Date() })
        .where(eq(walletTransaction.reference, reference))
      console.error('Paystack wallet funding initialization failed.', error)
      return NextResponse.json({ error: 'Wallet funding could not be initialized.' }, { status: 502 })
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in to fund your wallet.' }, { status: 401 })
    if (error instanceof Error && error.message.includes('not configured')) return NextResponse.json({ error: safeErrorMessage(error, 'Wallet funding is temporarily unavailable.') }, { status: 503 })
    console.error('Wallet funding initialization failed.', error)
    return NextResponse.json({ error: 'Wallet funding could not be initialized.' }, { status: 500 })
  }
}
