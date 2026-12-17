import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

function getEncryptionKey() {
  const encodedKey = process.env.WALLET_ENCRYPTION_KEY
  if (!encodedKey) throw new Error('Wallet account encryption is not configured.')
  const key = Buffer.from(encodedKey, 'base64')
  if (key.length !== 32) throw new Error('WALLET_ENCRYPTION_KEY must be a base64-encoded 32-byte key.')
  return key
}

export function encryptWalletAccountNumber(accountNumber: string) {
  const key = getEncryptionKey()
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(accountNumber, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64url')).join('.')
}

export function decryptWalletAccountNumber(encryptedAccountNumber: string) {
  const key = getEncryptionKey()
  const parts = encryptedAccountNumber.split('.')
  if (parts.length !== 3) throw new Error('The saved wallet account is invalid.')
  const [iv, authTag, ciphertext] = parts.map((part) => Buffer.from(part, 'base64url'))
  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
    throw new Error('The saved wallet account is invalid.')
  }
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(authTag)
  const accountNumber = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  if (!/^\d{10}$/.test(accountNumber)) throw new Error('The saved wallet account is invalid.')
  return accountNumber
}
