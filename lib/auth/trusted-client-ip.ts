/**
 * Resolve client IP only from headers written by the hosting edge. A raw
 * x-forwarded-for value is client-controlled unless every proxy hop is known.
 */
const TRUSTED_HEADERS = new Set(['cf-connecting-ip', 'x-vercel-forwarded-for'])

export function getTrustedClientIp(
  headers: Headers,
  configuredHeader = process.env.TRUSTED_CLIENT_IP_HEADER
    || (process.env.VERCEL === '1' ? 'x-vercel-forwarded-for' : ''),
): string | null {
  const header = configuredHeader.toLowerCase().trim()
  if (!TRUSTED_HEADERS.has(header)) return null
  const raw = headers.get(header)
  const candidate = header === 'x-vercel-forwarded-for'
    ? raw?.split(',')[0]?.trim()
    : raw
  if (!candidate) return null
  const ip = candidate.trim()
  if (ip.length > 64 || !/^[a-fA-F0-9:.]+$/.test(ip)) return null
  return ip
}
