import { NextResponse } from 'next/server'
import { getSmeApiWallet } from '@/lib/vtu/smeapi'
import { getWalletContext } from '@/lib/wallet/server'

export async function GET() {
  try {
    const actor = await getWalletContext()
    if (actor.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Super Admin access is required.' }, { status: 403 })
    const result = await getSmeApiWallet()
    const account = result.data
    if (!account || Array.isArray(account) || typeof account !== 'object') {
      return NextResponse.json({ error: 'Provider account details are unavailable.' }, { status: 502 })
    }
    const record = account as Record<string, unknown>
    const balance = Number(record.wallet_balance ?? record.balance)
    if (!Number.isFinite(balance) || balance < 0) return NextResponse.json({ error: 'Provider balance is invalid.' }, { status: 502 })
    return NextResponse.json({
      id: typeof record.id === 'number' || typeof record.id === 'string' ? record.id : null,
      username: typeof record.username === 'string' ? record.username : null,
      walletBalance: balance,
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in as a Super Admin.' }, { status: 401 })
    }
    if (error instanceof Error && error.message.includes('SMEAPI') && error.message.includes('not configured')) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    console.error('SMEAPI provider account could not be loaded.', error)
    return NextResponse.json({ error: 'Provider account details could not be loaded.' }, { status: 502 })
  }
}
