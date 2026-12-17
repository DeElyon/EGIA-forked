import { NextResponse } from 'next/server'
import { validateKorapayWebhook } from '@/lib/payouts/korapay-webhook'
import { finalizePendingWalletTransfer } from '@/lib/wallet/finalize-transfer'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const rawBody = await request.text()
  const validation = validateKorapayWebhook(rawBody, request.headers.get('x-korapay-signature'))
  if (!validation.success) {
    const status = validation.code === 'NOT_CONFIGURED'
      ? 503
      : validation.code === 'INVALID_PAYLOAD'
        ? 400
        : 401
    return NextResponse.json({ error: validation.error }, { status })
  }

  const { event, data } = validation.data
  const expectedStatus = event === 'transfer.success' ? 'success' : 'failed'
  if (data.status !== expectedStatus) {
    return NextResponse.json({ error: 'The webhook event and payout status do not match.' }, { status: 400 })
  }

  try {
    const finalized = await finalizePendingWalletTransfer({
      reference: data.reference,
      status: data.status,
      amount: data.amount,
      currency: data.currency,
    })
    if (finalized === 'NOT_FOUND') {
      return NextResponse.json({ error: 'The payout transaction was not found.' }, { status: 404 })
    }
    if (finalized === 'MISMATCH') {
      return NextResponse.json({ error: 'The webhook amount or currency does not match.' }, { status: 409 })
    }
    return NextResponse.json({
      success: true,
      status: finalized,
      reference: data.reference,
    })
  } catch (error) {
    console.error('Korapay payout webhook could not be finalized.', error)
    return NextResponse.json({ error: 'The payout webhook could not be processed.' }, { status: 500 })
  }
}
