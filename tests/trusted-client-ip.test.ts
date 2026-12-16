import test from 'node:test'
import assert from 'node:assert/strict'
import { getTrustedClientIp } from '../lib/auth/trusted-client-ip'

test('uses Cloudflare supplied client address', () => {
  const headers = new Headers({ 'cf-connecting-ip': '203.0.113.8' })
  assert.equal(getTrustedClientIp(headers, 'cf-connecting-ip'), '203.0.113.8')
})

test('uses Vercel supplied address and ignores raw forwarded chains', () => {
  const headers = new Headers({
    'x-vercel-forwarded-for': '198.51.100.11, 10.0.0.2',
    'x-forwarded-for': '192.0.2.99',
  })
  assert.equal(getTrustedClientIp(headers, 'x-vercel-forwarded-for'), '198.51.100.11')
})

test('does not trust caller supplied forwarding headers without a known edge', () => {
  const headers = new Headers({
    'x-forwarded-for': '192.0.2.99',
    'x-real-ip': '192.0.2.99',
  })
  assert.equal(getTrustedClientIp(headers, 'x-forwarded-for'), null)
  assert.equal(getTrustedClientIp(headers), null)
})
