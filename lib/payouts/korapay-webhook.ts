import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

const webhookSchema = z.object({
  event: z.enum(['transfer.success', 'transfer.failed']),
  data: z.object({
    reference: z.string().trim().min(1).max(128),
    status: z.enum(['success', 'failed']),
    amount: z.union([z.number(), z.string().regex(/^\d+(?:\.\d{1,2})?$/)]),
    currency: z.string().trim().toUpperCase(),
  }).passthrough(),
}).strict()

export function validateKorapayWebhook(rawBody: string, signature: string | null) {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    return { success: false as const, code: 'INVALID_PAYLOAD' as const, error: 'The webhook payload is invalid.' }
  }
  const validation = webhookSchema.safeParse(parsed)
  if (!validation.success) {
    return { success: false as const, code: 'INVALID_PAYLOAD' as const, error: 'The webhook payload is invalid.' }
  }
  const secret = process.env.KORAPAY_SECRET_KEY
  if (!secret) {
    return { success: false as const, code: 'NOT_CONFIGURED' as const, error: 'Korapay webhook services are not configured.' }
  }
  if (!validKorapayWebhookSignature(validation.data.data, signature, secret)) {
    return { success: false as const, code: 'INVALID_SIGNATURE' as const, error: 'The webhook signature is invalid.' }
  }
  return { success: true as const, data: validation.data }
}

export function validKorapayWebhookSignature(
  data: unknown,
  signature: string | null,
  secret = process.env.KORAPAY_SECRET_KEY,
) {
  if (!secret || !signature) return false
  const normalized = signature.trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(normalized)) return false
  const expected = createHmac('sha256', secret)
    .update(JSON.stringify(data))
    .digest('hex')
  const suppliedBuffer = Buffer.from(normalized, 'hex')
  const expectedBuffer = Buffer.from(expected, 'hex')
  return suppliedBuffer.length === expectedBuffer.length &&
    timingSafeEqual(suppliedBuffer, expectedBuffer)
}
