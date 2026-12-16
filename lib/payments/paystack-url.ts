const DEFAULT_PAYSTACK_BASE_URL = 'https://api.paystack.co'

/**
 * Returns a Paystack API URL while restricting configurable origins to the
 * official HTTPS API host. This prevents deployment config from becoming an
 * SSRF vector.
 */
export function paystackApiUrl(path: string) {
  const configured = process.env.PAYSTACK_BASE_URL?.trim() || DEFAULT_PAYSTACK_BASE_URL
  let base: URL
  try {
    base = new URL(configured)
  } catch {
    throw new Error('PAYSTACK_BASE_URL must be a valid Paystack API URL.')
  }
  if (base.protocol !== 'https:' || base.hostname !== 'api.paystack.co' || base.username || base.password || base.port) {
    throw new Error('PAYSTACK_BASE_URL must use the official HTTPS Paystack API host.')
  }
  const prefix = base.pathname.replace(/\/$/, '')
  const suffix = path.startsWith('/') ? path : `/${path}`
  return new URL(`${prefix}${suffix}`, base.origin).toString()
}
