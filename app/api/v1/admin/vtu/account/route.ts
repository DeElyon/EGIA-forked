import { NextResponse } from 'next/server'
import { directCouponRequest } from '@/lib/vtu/directcoupon'
import { getWalletContext } from '@/lib/wallet/server'

export async function GET() {
  try {
    const actor = await getWalletContext()
    if (actor.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Super Admin access is required.' }, { status: 403 })
    const result = await directCouponRequest('/api/user')
    const account = result.data
    if (!account || Array.isArray(account)) return NextResponse.json({ error: 'Provider account details are unavailable.' }, { status: 502 })
    const balance = Number(account.wallet_balance)
    if (!Number.isFinite(balance) || balance < 0) return NextResponse.json({ error: 'Provider balance is invalid.' }, { status: 502 })
    return NextResponse.json({
      id: typeof account.id === 'number' || typeof account.id === 'string' ? account.id : null,
      username: typeof account.username === 'string' ? account.username : null,
      walletBalance: balance,
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json({ error: 'Sign in as a Super Admin.' }, { status: 401 })
    }
    if (error instanceof Error && error.message === 'DirectCoupon VTU services are not configured.') {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    console.error('DirectCoupon provider account could not be loaded.', error)
    return NextResponse.json({ error: 'Provider account details could not be loaded.' }, { status: 502 })
  }
}
