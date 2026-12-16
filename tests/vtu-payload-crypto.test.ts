import test from 'node:test'
import assert from 'node:assert/strict'
import {
  decryptVtuPayload,
  decryptVtuResult,
  encryptVtuPayload,
  encryptVtuResult,
} from '../lib/vtu/payload-crypto'

test('VTU payloads and provider results are encrypted and round-trip', () => {
  const previousKey = process.env.VTU_PAYLOAD_ENCRYPTION_KEY
  process.env.VTU_PAYLOAD_ENCRYPTION_KEY = 'a'.repeat(64)
  try {
    const payload = { phone_number: '08012345678', plan_id: 123 }
    const encryptedPayload = encryptVtuPayload(payload)
    assert.equal(encryptedPayload.includes(payload.phone_number), false)
    assert.deepEqual(decryptVtuPayload(encryptedPayload), payload)

    const result = [{ pin: '1234-5678', status: 'SUCCESS' }]
    const encryptedResult = encryptVtuResult(result)
    assert.equal(encryptedResult.includes('1234-5678'), false)
    assert.deepEqual(decryptVtuResult(encryptedResult), result)
  } finally {
    if (previousKey === undefined) delete process.env.VTU_PAYLOAD_ENCRYPTION_KEY
    else process.env.VTU_PAYLOAD_ENCRYPTION_KEY = previousKey
  }
})

test('tampered VTU ciphertext cannot be decrypted', () => {
  const previousKey = process.env.VTU_PAYLOAD_ENCRYPTION_KEY
  process.env.VTU_PAYLOAD_ENCRYPTION_KEY = 'b'.repeat(64)
  try {
    const encrypted = encryptVtuPayload({ plan_id: 123 })
    const parts = encrypted.split(':')
    parts[3] = `${parts[3]}00`
    assert.throws(() => decryptVtuPayload(parts.join(':')))
  } finally {
    if (previousKey === undefined) delete process.env.VTU_PAYLOAD_ENCRYPTION_KEY
    else process.env.VTU_PAYLOAD_ENCRYPTION_KEY = previousKey
  }
})
