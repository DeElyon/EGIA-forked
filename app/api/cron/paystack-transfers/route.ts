import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { reconcilePendingWalletTransfers } from '@/lib/wallet/reconcile-transfers'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET
  const value = request.headers.get('authorization') || ''
  if (!secret || !value.startsWith('Bearer ')) return false
  const supplied = Buffer.from(value.slice(7))
  const expected = Buffer.from(secret)
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}

export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json({ success: true, ...await reconcilePendingWalletTransfers() })
  } catch (error) {
    console.error('Paystack transfer reconciliation job failed.', error)
    return NextResponse.json({ error: 'Transfer reconciliation failed.' }, { status: 500 })
  }
}
