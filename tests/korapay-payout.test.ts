import test from 'node:test'
import assert from 'node:assert/strict'
import {
  disburseKorapayPayout,
  KorapayPayoutError,
  korapayApiUrl,
  verifyKorapayPayout,
} from '../lib/payouts/korapay'
import { validKorapayWebhookSignature, validateKorapayWebhook } from '../lib/payouts/korapay-webhook'
import { createHmac } from 'node:crypto'

async function withKorapayConfig(run: () => Promise<void>) {
  const previousSecret = process.env.KORAPAY_SECRET_KEY
  const previousBaseUrl = process.env.KORAPAY_BASE_URL
  process.env.KORAPAY_SECRET_KEY = 'test-secret'
  process.env.KORAPAY_BASE_URL = 'https://api.korapay.com/merchant'
  try {
    await run()
  } finally {
    if (previousSecret === undefined) delete process.env.KORAPAY_SECRET_KEY
    else process.env.KORAPAY_SECRET_KEY = previousSecret
    if (previousBaseUrl === undefined) delete process.env.KORAPAY_BASE_URL
    else process.env.KORAPAY_BASE_URL = previousBaseUrl
  }
}

test('Korapay payout API is restricted to the official merchant origin', () => {
  assert.equal(
    korapayApiUrl('/api/v1/transactions/disburse'),
    'https://api.korapay.com/merchant/api/v1/transactions/disburse',
  )
})

test('Korapay single payout sends the bank account and returns processing status', async () => {
  await withKorapayConfig(async () => {
    const previousFetch = globalThis.fetch
    let requestUrl = ''
    let requestBody = ''
    globalThis.fetch = (async (url, init) => {
      requestUrl = String(url)
      requestBody = String(init?.body || '')
      return new Response(JSON.stringify({
        status: true,
        message: 'transfer initiated successfully',
        data: {
          reference: 'withdrawal-123',
          status: 'processing',
          amount: '1000.00',
          currency: 'NGN',
        },
      }), { status: 201 })
    }) as typeof fetch
    try {
      const result = await disburseKorapayPayout({
        reference: 'withdrawal-123',
        amount: 1000,
        bankCode: '033',
        accountNumber: '0123456789',
        customerName: 'Test User',
        customerEmail: 'test@example.com',
        customerPhone: '+2348012345678',
        narration: 'Wallet withdrawal',
      })
      assert.equal(result.status, 'processing')
      assert.equal(requestUrl, 'https://api.korapay.com/merchant/api/v1/transactions/disburse')
      const body = JSON.parse(requestBody)
      assert.equal(body.destination.bank_account.bank, '033')
      assert.equal(body.destination.bank_account.account, '0123456789')
      assert.equal(body.destination.amount, '1000.00')
      assert.equal(body.destination.customer.phone, '+2348012345678')
    } finally {
      globalThis.fetch = previousFetch
    }
  })
})

test('Korapay client errors are definite payout rejections', async () => {
  await withKorapayConfig(async () => {
    const previousFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(
      JSON.stringify({ status: false, message: 'Invalid bank account', data: null }),
      { status: 400 },
    )) as typeof fetch
    try {
      await assert.rejects(disburseKorapayPayout({
        reference: 'withdrawal-123',
        amount: 1000,
        bankCode: '033',
        accountNumber: '0123456789',
        customerName: 'Test User',
        customerEmail: 'test@example.com',
        customerPhone: '+2348012345678',
        narration: 'Wallet withdrawal',
      }), (error: unknown) => {
        assert.ok(error instanceof KorapayPayoutError)
        assert.equal(error.outcome, 'REJECTED')
        return true
      })

      test('Korapay server errors remain uncertain', async () => {
        await withKorapayConfig(async () => {
          const previousFetch = globalThis.fetch
          globalThis.fetch = (async () => new Response(
            JSON.stringify({ status: false, message: 'Provider unavailable', data: null }),
            { status: 503 },
          )) as typeof fetch
          try {
            await assert.rejects(disburseKorapayPayout({
              reference: 'withdrawal-123',
              amount: 1000,
              bankCode: '033',
              accountNumber: '0123456789',
              customerName: 'Test User',
              customerEmail: 'test@example.com',
              customerPhone: '+2348012345678',
              narration: 'Wallet withdrawal',
            }), (error: unknown) => {
              assert.ok(error instanceof KorapayPayoutError)
              assert.equal(error.outcome, 'UNKNOWN')
              return true
            })
          } finally {
            globalThis.fetch = previousFetch
          }
        })
      })
    } finally {
      globalThis.fetch = previousFetch
    }
  })
})

test('Korapay verification reads a successful payout status', async () => {
  await withKorapayConfig(async () => {
    const previousFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(JSON.stringify({
      status: true,
      message: 'Transaction retrieved successfully',
      data: {
        reference: 'withdrawal-123',
        status: 'success',
        amount: 1000,
        currency: 'NGN',
      },
    }), { status: 200 })) as typeof fetch
    try {
      const result = await verifyKorapayPayout('withdrawal-123')
      assert.equal(result.status, 'success')
      assert.equal(result.reference, 'withdrawal-123')
    } finally {
      globalThis.fetch = previousFetch
    }
  })

  test('Korapay webhook signature validates only the data object', () => {
    const data = {
      reference: 'withdrawal-123',
      status: 'success',
      amount: 1000,
      currency: 'NGN',
    }
    const signature = createHmac('sha256', 'test-secret')
      .update(JSON.stringify(data))
      .digest('hex')
    assert.equal(validKorapayWebhookSignature(data, signature, 'test-secret'), true)
    assert.equal(validKorapayWebhookSignature({ ...data, amount: 1001 }, signature, 'test-secret'), false)
  })

  test('Korapay webhook validation rejects an invalid signature', () => {
    const previousSecret = process.env.KORAPAY_SECRET_KEY
    process.env.KORAPAY_SECRET_KEY = 'test-secret'
    try {
      const data = {
        reference: 'withdrawal-123',
        status: 'success',
        amount: 1000,
        currency: 'NGN',
      }
      const body = JSON.stringify({ event: 'transfer.success', data })
      const signature = createHmac('sha256', 'test-secret')
        .update(JSON.stringify(data))
        .digest('hex')
      const result = validateKorapayWebhook(body, `${signature.slice(0, -1)}0`)
      assert.equal(result.success, false)
    } finally {
      if (previousSecret === undefined) delete process.env.KORAPAY_SECRET_KEY
      else process.env.KORAPAY_SECRET_KEY = previousSecret
    }
  })
})
