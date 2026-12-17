import 'server-only'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const ENCRYPTION_VERSION = 'v1'

function getEncryptionKey() {
  const configured = process.env.VTU_PAYLOAD_ENCRYPTION_KEY
  if (!configured || !/^[0-9a-f]{64}$/i.test(configured)) {
    throw new Error('VTU_PAYLOAD_ENCRYPTION_KEY must be configured as 64 hexadecimal characters.')
  }
  return Buffer.from(configured, 'hex')
}

export function assertVtuEncryptionKeyConfigured() {
  getEncryptionKey()
}

export function encryptVtuPayload(value: Record<string, string | number | boolean>) {
  return encryptValue(value)
}

export function decryptVtuPayload(value: string): Record<string, string | number | boolean> {
  const parsed = decryptValue(value)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Stored bill-payment details are invalid.')
  }
  for (const field of Object.values(parsed)) {
    if (typeof field !== 'string' && typeof field !== 'number' && typeof field !== 'boolean') {
      throw new Error('Stored bill-payment details are invalid.')
    }
  }
  return parsed as Record<string, string | number | boolean>
}

export function encryptVtuResult(value: unknown) {
  return encryptValue(value)
}

export function decryptVtuResult(value: string): unknown {
  return decryptValue(value)
}

export function decryptVtuResultOrNull(value: string): unknown | null {
  try {
    return decryptVtuResult(value)
  } catch (error) {
    console.error('Stored bill provider result could not be decrypted.', error)
    return null
  }
}

function encryptValue(value: unknown) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv)
  const serialized = JSON.stringify(value)
  if (serialized === undefined) throw new Error('Bill provider result cannot be encrypted.')
  const encrypted = Buffer.concat([cipher.update(serialized, 'utf8'), cipher.final()])
  return [ENCRYPTION_VERSION, iv.toString('hex'), cipher.getAuthTag().toString('hex'), encrypted.toString('hex')].join(':')
}

function decryptValue(value: string): unknown {
  const [version, ivHex, tagHex, ciphertextHex, ...extra] = value.split(':')
  if (version !== ENCRYPTION_VERSION || !ivHex || !tagHex || !ciphertextHex || extra.length) {
    throw new Error('Stored bill-payment details are invalid.')
  }
  const decipher = createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(ivHex, 'hex'))
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(ciphertextHex, 'hex')),
    decipher.final(),
  ]).toString('utf8')
  const parsed: unknown = JSON.parse(plaintext)
  return parsed
}
