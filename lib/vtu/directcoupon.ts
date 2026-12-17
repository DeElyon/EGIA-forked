import 'server-only'

const DEFAULT_BASE_URL = 'https://directcoupon.com.ng'

export class DirectCouponError extends Error {
  constructor(
    message: string,
    readonly outcome: 'REJECTED' | 'UNKNOWN',
  ) {
    super(message)
    this.name = 'DirectCouponError'
  }
}

export function getDirectCouponConfig() {
  const token = process.env.DATA_API || process.env.DIRECTCOUPON_TOKEN
  if (!token) throw new Error('DirectCoupon VTU services are not configured.')

  const baseUrl = new URL(process.env.DATA_BASE_URL || DEFAULT_BASE_URL)
  if (
    baseUrl.protocol !== 'https:' ||
    baseUrl.hostname !== 'directcoupon.com.ng' ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.pathname !== '/' ||
    baseUrl.search ||
    baseUrl.hash
  ) {
    throw new Error('DirectCoupon base URL must be a valid HTTPS origin.')
  }

  return { token, baseUrl: baseUrl.origin }
}

export async function directCouponRequest(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: Record<string, string | number | boolean> } = {},
): Promise<DirectCouponResult> {
  const { token, baseUrl } = getDirectCouponConfig()
  let response: Response
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: options.method || 'GET',
      headers: {
        Authorization: `Token ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new DirectCouponError('The provider did not confirm the bill purchase.', 'UNKNOWN')
  }

  const raw = await response.text().catch(() => '')
  let result: unknown
  try {
    result = raw.trim() ? JSON.parse(raw) : null
  } catch {
    throw new DirectCouponError('The bill provider returned an unreadable response.', 'UNKNOWN')
  }
  // DirectCoupon's /api/plans endpoint returns a bare JSON array; other
  // endpoints use the { error, data } envelope.
  if (Array.isArray(result)) {
    if (!response.ok) throw new DirectCouponError('The provider did not confirm the bill purchase.', 'UNKNOWN')
    if (result.some((entry) => !isRecord(entry))) {
      throw new DirectCouponError('The bill provider returned an unreadable response.', 'UNKNOWN')
    }
    return { error: false, data: result as Record<string, unknown>[] }
  }
  if (!isRecord(result)) {
    throw new DirectCouponError('The bill provider returned an unreadable response.', 'UNKNOWN')
  }
  if (!response.ok && response.status >= 500) {
    throw new DirectCouponError('The provider did not confirm the bill purchase.', 'UNKNOWN')
  }
  if (!response.ok || result.error === true) {
    const description = typeof result.desc === 'string'
      ? result.desc
      : 'The bill provider could not complete the request.'
    throw new DirectCouponError(description.slice(0, 200), 'REJECTED')
  }
  let data: DirectCouponResult['data']
  if (Array.isArray(result.data)) {
    const records: Record<string, unknown>[] = []
    for (const entry of result.data) {
      if (!isRecord(entry)) throw new DirectCouponError('The bill provider returned an unreadable response.', 'UNKNOWN')
      records.push(entry)
    }
    data = records
  } else if (result.data === undefined || isRecord(result.data)) {
    data = result.data
  } else {
    throw new DirectCouponError('The bill provider returned an unreadable response.', 'UNKNOWN')
  }
  return {
    error: result.error === true,
    desc: typeof result.desc === 'string' ? result.desc : undefined,
    code: typeof result.code === 'string' ? result.code : undefined,
    ref: typeof result.ref === 'string' ? result.ref : undefined,
    data,
  }
}

export type DirectCouponResult = {
  error?: boolean
  code?: string
  desc?: string
  data?: Record<string, unknown> | Array<Record<string, unknown>>
  ref?: string
}

export function getProviderData(result: DirectCouponResult): Record<string, unknown>[] {
  if (Array.isArray(result.data)) return result.data
  return result.data ? [result.data] : []
}

/** Provider purchase references are returned inside `data.ref` by DirectCoupon. */
export function getProviderReference(result: DirectCouponResult): string | null {
  if (typeof result.ref === 'string') return result.ref.slice(0, 128)
  const data = getProviderData(result)[0]
  return typeof data?.ref === 'string' ? data.ref.slice(0, 128) : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
