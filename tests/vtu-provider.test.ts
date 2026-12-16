import test from 'node:test'
import assert from 'node:assert/strict'
import { DirectCouponError, directCouponRequest } from '../lib/vtu/directcoupon'
import { resolveBill } from '../lib/vtu/products'

async function withProviderConfig(run: () => Promise<void>) {
  const previousToken = process.env.DATA_API
  const previousBaseUrl = process.env.DATA_BASE_URL
  process.env.DATA_API = 'test-token'
  process.env.DATA_BASE_URL = 'https://directcoupon.com.ng'
  try {
    await run()
  } finally {
    if (previousToken === undefined) delete process.env.DATA_API
    else process.env.DATA_API = previousToken
    if (previousBaseUrl === undefined) delete process.env.DATA_BASE_URL
    else process.env.DATA_BASE_URL = previousBaseUrl
  }
}

test('provider server errors remain uncertain and are not refunded as definite failures', async () => {
  await withProviderConfig(async () => {
    const previousFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response('{"error":true}', { status: 503 })) as typeof fetch
    try {
      await assert.rejects(directCouponRequest('/api/airtime', { method: 'POST', body: { amount: 100 } }), (error: unknown) => {
        assert.ok(error instanceof DirectCouponError)
        assert.equal(error.outcome, 'UNKNOWN')
        return true
      })
    } finally {
      globalThis.fetch = previousFetch
    }
  })
})

test('provider client errors are definite rejections', async () => {
  await withProviderConfig(async () => {
    const previousFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response('{"error":true,"desc":"invalid"}', { status: 400 })) as typeof fetch
    try {
      await assert.rejects(directCouponRequest('/api/airtime', { method: 'POST', body: { amount: 100 } }), (error: unknown) => {
        assert.ok(error instanceof DirectCouponError)
        assert.equal(error.outcome, 'REJECTED')
        return true
      })
    } finally {
      globalThis.fetch = previousFetch
    }
  })
})

test('resolved data plans use a validated numeric provider plan ID', async () => {
  await withProviderConfig(async () => {
    const previousFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(
      JSON.stringify({ data: [{ plan_id: '12', name: '1GB', amount: 500 }] }),
      { status: 200 },
    )) as typeof fetch
    try {
      const resolved = await resolveBill(
        { service: 'DATA', planId: '12', phone: '08012345678' },
        '7c9e6679-7425-40de-944b-e07fc1f90ae7',
      )
      assert.equal(resolved.amount, 500)
      assert.equal(resolved.providerBody.plan_id, 12)
      assert.equal(typeof resolved.providerBody.plan_id, 'number')
      assert.equal(resolved.recipientMasked, '*******5678')
    } finally {
      globalThis.fetch = previousFetch
    }
  })
})

test('resolved data plans reject non-numeric provider plan IDs and unsafe prices', async () => {
  await withProviderConfig(async () => {
    const previousFetch = globalThis.fetch
    try {
      globalThis.fetch = (async () => new Response(
        JSON.stringify({ data: [{ plan_id: 'abc', name: 'Bad plan', amount: 500 }] }),
        { status: 200 },
      )) as typeof fetch
      await assert.rejects(
        resolveBill({ service: 'DATA', planId: 'abc', phone: '08012345678' }, '7c9e6679-7425-40de-944b-e07fc1f90ae7'),
        /invalid provider ID/,
      )

      globalThis.fetch = (async () => new Response(
        JSON.stringify({ data: [{ plan_id: '99', name: 'Overpriced', amount: 5_000_000 }] }),
        { status: 200 },
      )) as typeof fetch
      await assert.rejects(
        resolveBill({ service: 'DATA', planId: '99', phone: '08012345678' }, '7c9e6679-7425-40de-944b-e07fc1f90ae7'),
        /amount returned by the provider is invalid/,
      )
    } finally {
      globalThis.fetch = previousFetch
    }
  })
})
