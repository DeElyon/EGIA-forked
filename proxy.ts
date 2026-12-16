import { type NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/middleware'
import { isPublicRoute } from '@/lib/public-routes'
import { handleReadOnlyGuard } from '@/lib/read-only-guard'
import { getTrustedClientIp } from '@/lib/auth/trusted-client-ip'

interface RateLimitInfo {
  count: number
  resetTime: number
}

const rateLimitMap = new Map<string, RateLimitInfo>()

const LIMIT_GENERAL = 200
const LIMIT_AUTH_API = 30
const WINDOW_MS = 60 * 1000 // 1 minute

function withSecurityHeaders(res: NextResponse) {
  res.headers.set('X-Frame-Options', 'SAMEORIGIN')
  res.headers.set('X-Content-Type-Options', 'nosniff')
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.headers.set('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)')
  res.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload')
  return res
}

/**
 * Use a platform-provided address only. x-forwarded-for can be supplied by the
 * caller and is not safe to use as a rate-limit identity.
 */
function getClientIp(request: NextRequest): string | null {
  const requestWithIp = request as NextRequest & { ip?: string }
  return requestWithIp.ip || getTrustedClientIp(request.headers)
}

function pruneRateLimitMap(now: number) {
  if (rateLimitMap.size < 10_000) return
  for (const [key, value] of rateLimitMap) {
    if (now > value.resetTime) rateLimitMap.delete(key)
  }
}

function copyCookies(from: NextResponse, to: NextResponse) {
  from.cookies.getAll().forEach((cookie) => {
    to.cookies.set(cookie)
  })
  return to
}

function redirectWithSessionCookies(url: URL, sessionResponse: NextResponse) {
  return withSecurityHeaders(copyCookies(sessionResponse, NextResponse.redirect(url)))
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  const readOnlyResponse = await handleReadOnlyGuard(request)
  if (readOnlyResponse) {
    return withSecurityHeaders(readOnlyResponse)
  }

  // Server Action requests must always reach Next's action handler, which
  // returns the RSC response expected by the client router. The auth action
  // applies its own per-account/IP limit; a proxy-generated plain-text 429
  // here is surfaced by Next as "An unexpected response was received".
  const isServerAction = request.headers.has('next-action')

  // Rate Limiting
  const ip = getClientIp(request)
  const isAuthRoute = pathname.startsWith('/auth/') || pathname.startsWith('/api/')
  const limit = isAuthRoute ? LIMIT_AUTH_API : LIMIT_GENERAL
  const windowMs = isAuthRoute ? (5 * 60 * 1000) : WINDOW_MS

  const now = Date.now()
  const canRateLimitByIp = !isServerAction && !!ip
  if (canRateLimitByIp) pruneRateLimitMap(now)
  const rateLimitKey = `${ip}:${isAuthRoute ? 'auth-api' : 'general'}`
  const rateLimitInfo = canRateLimitByIp ? rateLimitMap.get(rateLimitKey) : undefined

  if (canRateLimitByIp && !rateLimitInfo) {
    rateLimitMap.set(rateLimitKey, { count: 1, resetTime: now + windowMs })
  } else if (canRateLimitByIp && rateLimitInfo) {
    if (now > rateLimitInfo.resetTime) {
      rateLimitMap.set(rateLimitKey, { count: 1, resetTime: now + windowMs })
    } else {
      rateLimitInfo.count += 1
      if (rateLimitInfo.count > limit) {
        if (pathname.startsWith('/api/')) {
          return withSecurityHeaders(
            new NextResponse(
              JSON.stringify({ error: 'Too many requests. Please try again later.' }),
              {
                status: 429,
                headers: {
                  'Content-Type': 'application/json',
                  'Retry-After': Math.ceil((rateLimitInfo.resetTime - now) / 1000).toString(),
                },
              }
            )
          )
        } else {
          return withSecurityHeaders(
            new NextResponse(
              'Too many requests. Please try again later.',
              {
                status: 429,
                headers: {
                  'Retry-After': Math.ceil((rateLimitInfo.resetTime - now) / 1000).toString(),
                },
              }
            )
          )
        }
      }
    }
  }

  const { supabase, response } = createClient(request)

  // Check if it's a public route
  const isPublic = isPublicRoute(pathname)

  // Refresh session if it exists
  const { data: { user } } = await supabase.auth.getUser()
  const isAuthenticated = !!user
  const mustChangePassword = user?.app_metadata?.must_change_password === true
  const allowedPasswordSetupApi = (pathname === '/api/v1/auth/change-password' && request.method === 'POST')
    || (pathname === '/api/v1/auth/logout' && request.method === 'POST')
    || (pathname === '/api/v1/auth/me' && request.method === 'GET')

  if (isAuthenticated && mustChangePassword && pathname !== '/auth/change-password') {
    if (pathname.startsWith('/api/') && !allowedPasswordSetupApi) {
      return withSecurityHeaders(NextResponse.json({ error: 'Change your temporary password before continuing.' }, { status: 403 }))
    }
    if (allowedPasswordSetupApi) return withSecurityHeaders(response)
    const url = request.nextUrl.clone()
    url.pathname = '/auth/change-password'
    url.search = ''
    return redirectWithSessionCookies(url, response)
  }

  if (isAuthenticated && !mustChangePassword && pathname === '/auth/change-password') {
    return redirectWithSessionCookies(new URL('/dashboard-redirect', request.url), response)
  }

  if (!isAuthenticated && !isPublic && !pathname.startsWith('/api/')) {
    const url = request.nextUrl.clone()
    url.pathname = '/auth/signin'
    return redirectWithSessionCookies(url, response)
  }

  // To prevent infinite redirect loop (ERR_TOO_MANY_REDIRECTS) when dashboard loading has errors,
  // we do not automatically redirect to the dashboard if the signin page has an error parameter.
  const hasErrorParam = request.nextUrl.searchParams.has('error') || request.nextUrl.searchParams.has('unauthorized')

  // If already logged in and hitting signin/signup, go to dashboard
  if (isAuthenticated && !hasErrorParam && (pathname === '/auth/signin' || pathname === '/auth/signup')) {
    return redirectWithSessionCookies(new URL('/dashboard-redirect', request.url), response)
  }

  // Direct base /dashboard path to /dashboard-redirect
  if (isAuthenticated && (pathname === '/dashboard' || pathname === '/dashboard/')) {
    return redirectWithSessionCookies(new URL('/dashboard-redirect', request.url), response)
  }

  return withSecurityHeaders(response)
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|sw\\.js|firebase-messaging-sw\\.js|manifest\\.json|manifest\\.webmanifest|robots\\.txt|sitemap\\.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|json|webmanifest|txt|xml)$).*)',
  ],
}
