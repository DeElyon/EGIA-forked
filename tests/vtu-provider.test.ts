import test from 'node:test'
import assert from 'node:assert/strict'
import { DirectCouponError, directCouponRequest } from '../lib/vtu/directcoupon'
import { resolveBill } from '../lib/vtu/products'
import { smeApiRequest, SmeApiError } from '../lib/vtu/smeapi'

async function withProviderConfig(run: () => Promise<void>) {
  const previousToken = process.env.DATA_API
  const previousBaseUrl = process.env.DATA_BASE_URL
  const previousSmeApiKey = process.env.SMEAPI_API_KEY
  const previousSmeApiBaseUrl = process.env.SMEAPI_BASE_URL
  process.env.DATA_API = 'test-token'
  process.env.DATA_BASE_URL = 'https://directcoupon.com.ng'
  process.env.SMEAPI_API_KEY = 'test-smeapi-token'
  process.env.SMEAPI_BASE_URL = 'https://smeapi.com.ng'
  try {
    await run()
  } finally {
    if (previousToken === undefined) delete process.env.DATA_API
    else process.env.DATA_API = previousToken
    if (previousBaseUrl === undefined) delete process.env.DATA_BASE_URL
    else process.env.DATA_BASE_URL = previousBaseUrl
    if (previousSmeApiKey === undefined) delete process.env.SMEAPI_API_KEY
    else process.env.SMEAPI_API_KEY = previousSmeApiKey
    if (previousSmeApiBaseUrl === undefined) delete process.env.SMEAPI_BASE_URL
    else process.env.SMEAPI_BASE_URL = previousSmeApiBaseUrl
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
      JSON.stringify({ status: 'success', data: [{ id: 12, network_id: 1, network: 'MTN', name: '1GB', type: 'SME', days: '30days', price: 500 }] }),
      { status: 200 },
    )) as typeof fetch
    try {
      const resolved = await resolveBill(
        { service: 'DATA', planId: '12', phone: '08012345678', portedNumber: false },
        '7c9e6679-7425-40de-944b-e07fc1f90ae7',
      )
      assert.equal(resolved.amount, 500)
      assert.equal(resolved.providerBody.data_plan, 12)
      assert.equal(typeof resolved.providerBody.data_plan, 'number')
      assert.equal(resolved.providerBody.network, 1)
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
        JSON.stringify({ data: [{ plan_id: 'abc', network_id: '1', name: 'Bad plan', amount: 500 }] }),
        { status: 200 },
      )) as typeof fetch
      await assert.rejects(
        resolveBill({ service: 'DATA', planId: 'abc', phone: '08012345678', portedNumber: false }, '7c9e6679-7425-40de-944b-e07fc1f90ae7'),
        /invalid ID/,
      )

      globalThis.fetch = (async () => new Response(
        JSON.stringify({ data: [{ plan_id: '99', network_id: '1', name: 'Overpriced', amount: 5_000_000 }] }),
        { status: 200 },
      )) as typeof fetch
      await assert.rejects(
        resolveBill({ service: 'DATA', planId: '99', phone: '08012345678', portedNumber: false }, '7c9e6679-7425-40de-944b-e07fc1f90ae7'),
        /amount returned by the provider is invalid/,
      )
    } finally {
      globalThis.fetch = previousFetch
    }
  })
})

test('SMEAPI processing responses remain reconciliable', async () => {
  await withProviderConfig(async () => {
    const previousFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(
      JSON.stringify({ status: true, data: { ref: 'DATA-123', status: 'processing' } }),
      { status: 202 },
    )) as typeof fetch
    try {
      const result = await smeApiRequest('/api/data/', { network: 1, data_plan: 12, phone: '08031234567', ref: 'DATA-123' })
      assert.equal(result.status, 'processing')
      assert.equal(result.reference, 'DATA-123')
    } finally {
      globalThis.fetch = previousFetch
    }
  })
})

test('SMEAPI client errors are definite provider rejections', async () => {
  await withProviderConfig(async () => {
    const previousFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(
      JSON.stringify({ status: false, message: 'Invalid API key' }),
      { status: 401 },
    )) as typeof fetch
    try {
      await assert.rejects(smeApiRequest('/api/user/'), (error: unknown) => {
        assert.ok(error instanceof SmeApiError)
        assert.equal(error.outcome, 'REJECTED')
        return true
      })
    } finally {
      globalThis.fetch = previousFetch
    }
  })
})
