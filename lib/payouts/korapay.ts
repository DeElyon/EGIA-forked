import 'server-only'

const DEFAULT_KORAPAY_BASE_URL = 'https://api.korapay.com/merchant'

type KorapayResponse<T> = {
  status?: boolean | string
  message?: string
  data?: T
}

type KorapayPayoutData = {
  reference?: string
  status?: string
  amount?: number | string
  fee?: number | string
  currency?: string
}

export class KorapayPayoutError extends Error {
  constructor(
    message: string,
    readonly outcome: 'REJECTED' | 'UNKNOWN',
  ) {
    super(message)
    this.name = 'KorapayPayoutError'
  }
}

export function getKorapaySecret() {
  const secret = process.env.KORAPAY_SECRET_KEY
  if (!secret) throw new Error('Korapay payout services are not configured.')
  return secret
}

export function korapayApiUrl(path: string) {
  const configured = process.env.KORAPAY_BASE_URL?.trim() || DEFAULT_KORAPAY_BASE_URL
  let base: URL
  try {
    base = new URL(configured)
  } catch {
    throw new Error('KORAPAY_BASE_URL must be a valid Korapay API URL.')
  }
  if (
    base.protocol !== 'https:' ||
    base.hostname !== 'api.korapay.com' ||
    base.username ||
    base.password ||
    base.port ||
    base.pathname.replace(/\/$/, '') !== '/merchant'
  ) {
    throw new Error('KORAPAY_BASE_URL must use the official HTTPS Korapay merchant API.')
  }
  const suffix = path.startsWith('/') ? path : `/${path}`
  return new URL(`/merchant${suffix}`, base.origin).toString()
}

export async function disburseKorapayPayout(input: {
  reference: string
  amount: number
  bankCode: string
  accountNumber: string
  customerName: string
  customerEmail: string
  customerPhone: string
  narration: string
}) {
  const result = await korapayRequest<KorapayPayoutData>('/api/v1/transactions/disburse', {
    reference: input.reference,
    destination: {
      type: 'bank_account',
      amount: input.amount.toFixed(2),
      currency: 'NGN',
      narration: input.narration,
      bank_account: {
        bank: input.bankCode,
        account: input.accountNumber,
      },
      customer: {
        name: input.customerName,
        email: input.customerEmail,
        phone: input.customerPhone,
      },
    },
  })
  const status = normalizePayoutStatus(result.data?.status)
  if (!status) throw new KorapayPayoutError('Korapay did not return a payout status.', 'UNKNOWN')
  return {
    status,
    reference: result.data?.reference || input.reference,
    amount: result.data?.amount,
    fee: result.data?.fee,
    currency: result.data?.currency,
  }
}

export async function verifyKorapayPayout(reference: string) {
  const result = await korapayRequest<KorapayPayoutData>(
    `/api/v1/transactions/${encodeURIComponent(reference)}`,
  )
  const status = normalizePayoutStatus(result.data?.status)
  if (!status) throw new KorapayPayoutError('Korapay did not return a payout status.', 'UNKNOWN')
  return {
    status,
    reference: result.data?.reference || reference,
    amount: result.data?.amount,
    fee: result.data?.fee,
    currency: result.data?.currency,
  }
}

async function korapayRequest<T>(path: string, body?: Record<string, unknown>) {
  let response: Response
  try {
    response = await fetch(korapayApiUrl(path), {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${getKorapaySecret()}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
  } catch (error) {
    throw new KorapayPayoutError(
      error instanceof Error ? error.message : 'Korapay could not be reached.',
      'UNKNOWN',
    )
  }

  let result: unknown
  try {
    result = await response.json()
  } catch {
    throw new KorapayPayoutError('Korapay returned an unreadable response.', 'UNKNOWN')
  }
  if (!isRecord(result)) {
    throw new KorapayPayoutError('Korapay returned an unreadable response.', 'UNKNOWN')
  }
  const payload = result as KorapayResponse<T>
  const success = payload.status === true || payload.status === 'true'
  if (!response.ok || !success) {
    const message = typeof payload.message === 'string' ? payload.message : 'Korapay rejected the payout.'
    throw new KorapayPayoutError(message, response.status >= 500 ? 'UNKNOWN' : 'REJECTED')
  }
  return payload
}

function normalizePayoutStatus(status: string | undefined) {
  const normalized = status?.trim().toLowerCase()
  if (normalized === 'success' || normalized === 'failed' || normalized === 'processing') {
    return normalized
  }
  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
