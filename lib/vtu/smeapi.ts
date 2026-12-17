import 'server-only'

const DEFAULT_SMEAPI_BASE_URL = 'https://smeapi.com.ng'

export type SmeApiStatus = 'success' | 'processing' | 'failed'

export class SmeApiError extends Error {
  constructor(
    message: string,
    readonly outcome: 'REJECTED' | 'UNKNOWN',
  ) {
    super(message)
    this.name = 'SmeApiError'
  }
}

export type SmeApiResult = {
  status: SmeApiStatus
  data?: unknown
  reference?: string
  message?: string
}

export function getSmeApiConfig() {
  const token = process.env.SMEAPI_API_KEY || process.env.DATA_API || process.env.DIRECTCOUPON_TOKEN
  if (!token) throw new Error('SMEAPI VTU services are not configured.')
  const configured = process.env.SMEAPI_BASE_URL?.trim() || DEFAULT_SMEAPI_BASE_URL
  let baseUrl: URL
  try {
    baseUrl = new URL(configured)
  } catch {
    throw new Error('SMEAPI_BASE_URL must be a valid HTTPS URL.')
  }
  if (
    baseUrl.protocol !== 'https:' ||
    baseUrl.hostname !== 'smeapi.com.ng' ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.port ||
    baseUrl.pathname !== '/' ||
    baseUrl.search ||
    baseUrl.hash
  ) {
    throw new Error('SMEAPI_BASE_URL must use the official HTTPS SMEAPI origin.')
  }
  return { token, baseUrl: baseUrl.origin }
}

export async function smeApiRequest(
  path: string,
  body?: Record<string, string | number | boolean>,
): Promise<SmeApiResult> {
  const { token, baseUrl } = getSmeApiConfig()
  let response: Response
  try {
    response = await fetch(`${baseUrl}${path.startsWith('/') ? path : `/${path}`}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Token ${token}`,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
  } catch (error) {
    throw new SmeApiError(error instanceof Error ? error.message : 'SMEAPI could not be reached.', 'UNKNOWN')
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new SmeApiError('SMEAPI returned an unreadable response.', 'UNKNOWN')
  }
  const record = isRecord(payload) ? payload : null
  const responseStatus = normalizeStatus(record?.status)
  const reference = getReference(record) || getReference(record?.data)
  const message = typeof record?.message === 'string'
    ? record.message
    : typeof record?.desc === 'string'
      ? record.desc
      : undefined
  const data = record?.data ?? (Array.isArray(payload) ? payload : payload)

  if (response.status === 202 || responseStatus === 'processing') {
    return { status: 'processing', data, reference, message }
  }
  if (!response.ok || responseStatus === 'failed' || record?.error === true || record?.status === false || record?.status === 'false') {
    const outcome = response.status >= 500 ? 'UNKNOWN' : 'REJECTED'
    throw new SmeApiError(message || 'SMEAPI rejected the request.', outcome)
  }
  return {
    status: responseStatus === 'failed' ? 'failed' : 'success',
    data,
    reference,
    message,
  }
}

export async function getSmeApiCatalog() {
  return smeApiRequest('/api/catalog/')
}

export async function getSmeApiDataPlans() {
  return smeApiRequest('/api/dataplans/')
}

export async function getSmeApiWallet() {
  return smeApiRequest('/api/user/')
}

export async function getSmeApiStatus(reference: string) {
  return smeApiRequest('/api/status/', { ref: reference })
}

export function getSmeApiData(result: SmeApiResult): Record<string, unknown>[] {
  if (Array.isArray(result.data)) {
    return result.data.filter(isRecord)
  }
  return result.data && isRecord(result.data) ? [result.data] : []
}

export function getSmeApiProviderReference(result: SmeApiResult): string | null {
  if (result.reference) return result.reference
  const data = getSmeApiData(result)[0]
  return getReference(data)
}

function normalizeStatus(value: unknown): SmeApiStatus | null {
  const status = typeof value === 'string' ? value.trim().toLowerCase() : value
  if (status === true || status === 'true' || status === 'success' || status === 'successful') return 'success'
  if (status === 'processing' || status === 'pending') return 'processing'
  if (status === false || status === 'false' || status === 'failed' || status === 'failure') return 'failed'
  return null
}

function getReference(value: unknown) {
  if (!isRecord(value)) return undefined
  for (const key of ['ref', 'reference', 'transaction_reference', 'transactionReference']) {
    const reference = value[key]
    if (typeof reference === 'string' && reference.trim()) return reference.trim()
  }
  return undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
