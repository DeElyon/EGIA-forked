import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { nigerianBanks } from '@/lib/db/schema'
import { getPaystackSecret, getWalletContext, hasSameOrigin } from '@/lib/wallet/server'
import { rateLimit } from '@/lib/rate-limit'
import { paystackApiUrl } from '@/lib/payments/paystack-url'
import { safeErrorMessage } from '@/lib/user-facing-error'

const schema = z.object({ bankCode: z.string().trim().min(1).max(20), accountNumber: z.string().trim().regex(/^\d{10}$/) })

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin wallet requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid bank and 10-digit account number.' }, { status: 400 })
  try {
    const context = await getWalletContext()
    if (!['TEACHER', 'SCHOOL_ADMIN', 'STUDENT'].includes(context.role)) return NextResponse.json({ error: 'This account cannot add a withdrawal destination.' }, { status: 403 })
    const limit = rateLimit(`wallet-bank:${context.userId}`, 5, 60 * 60)
    if (!limit.allowed) return NextResponse.json({ error: 'Too many bank verification attempts. Try again later.' }, { status: 429 })
    const bank = await db.query.nigerianBanks.findFirst({
      where: and(eq(nigerianBanks.code, parsed.data.bankCode), eq(nigerianBanks.isActive, true)),
      columns: { code: true, name: true },
    })
    if (!bank) return NextResponse.json({ error: 'Select a supported bank.' }, { status: 400 })
    const query = new URLSearchParams({ account_number: parsed.data.accountNumber, bank_code: bank.code })
    const response = await fetch(`${paystackApiUrl('/bank/resolve')}?${query}`, {
      headers: { Authorization: `Bearer ${getPaystackSecret()}` }, cache: 'no-store', signal: AbortSignal.timeout(12_000),
    })
    const result = await response.json() as { status?: boolean; message?: string; data?: { account_name?: string } }
    if (!response.ok || !result.status || !result.data?.account_name?.trim()) {
      return NextResponse.json({ error: result.message || 'The bank could not confirm this account.' }, { status: 400 })
    }
    return NextResponse.json({ resolvedName: result.data.account_name.trim(), accountNumber: parsed.data.accountNumber, bankCode: bank.code, bankName: bank.name })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in before verifying a bank account.' }, { status: 401 })
    const message = safeErrorMessage(error, 'The bank account could not be verified. Please try again.')
    return NextResponse.json({ error: message }, { status: message.includes('not configured') ? 503 : 502 })
  }
}
