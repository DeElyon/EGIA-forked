import { asc, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { nigerianBanks } from '@/lib/db/schema'
import { getPaystackSecret } from '@/lib/wallet/server'
import { paystackApiUrl } from '@/lib/payments/paystack-url'

export async function GET() {
  try {
    const secret = getPaystackSecret()
    const response = await fetch(`${paystackApiUrl('/bank')}?currency=NGN`, {
      headers: { Authorization: `Bearer ${secret}` }, cache: 'no-store', signal: AbortSignal.timeout(12_000),
    })
    const result = await response.json() as { status?: boolean; data?: Array<{ code?: string; name?: string; currency?: string }> }
    if (response.ok && result.status && Array.isArray(result.data)) {
      const banks = result.data.filter((bank) => bank.code && bank.name && (!bank.currency || bank.currency === 'NGN'))
        .map(({ code, name }) => ({ code: code!, name: name! }))
        .sort((a, b) => a.name.localeCompare(b.name))
      return NextResponse.json({ banks }, { headers: { 'Cache-Control': 'private, max-age=3600' } })
    }

    // Use the curated local bank list only when Paystack's bank-list service is
    // temporarily unavailable; account resolution still validates with Paystack.
    const banks = await db.select({ name: nigerianBanks.name, code: nigerianBanks.code })
      .from(nigerianBanks)
      .where(eq(nigerianBanks.isActive, true))
      .orderBy(asc(nigerianBanks.name))
    return NextResponse.json({ banks, source: 'local-fallback' }, { headers: { 'Cache-Control': 'private, max-age=300' } })
  } catch (error) {
    console.error('Wallet bank list could not be loaded.', error)
    return NextResponse.json({ error: 'Supported banks could not be loaded.' }, { status: 500 })
  }
}
