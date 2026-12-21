import 'server-only'

import { createHash } from 'crypto'
import { sqlClient } from '@/lib/db'

const INITIAL_FAILURES = 3
const FAILURES_PER_LEVEL = 2
const INITIAL_LOCK_MINUTES = 5

function accountKey(scope: string, identifier: string) {
  return createHash('sha256')
    .update(`${scope}:${identifier.trim().toLowerCase()}`)
    .digest('hex')
}

export async function getAccountLockout(identifier: string, scope = 'login') {
  const key = accountKey(scope, identifier)
  const rows = await sqlClient<{ locked_until: Date | null }[]>`
    SELECT locked_until FROM public.account_login_lockout WHERE account_key = ${key}
  `
  const lockedUntil = rows[0]?.locked_until
  return lockedUntil && new Date(lockedUntil).getTime() > Date.now() ? new Date(lockedUntil) : null
}

export async function recordFailedLogin(identifier: string, scope = 'login') {
  const key = accountKey(scope, identifier)
  return sqlClient.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
    const rows = await tx<{
      failures_since_lock: number
      lock_level: number
      locked_until: Date | null
    }[]>`
      SELECT failures_since_lock, lock_level, locked_until
      FROM public.account_login_lockout WHERE account_key = ${key} FOR UPDATE
    `
    const row = rows[0]
    const currentlyLocked = row?.locked_until && new Date(row.locked_until).getTime() > Date.now()
    if (currentlyLocked) return new Date(row.locked_until!)

    const level = row?.lock_level ?? 0
    const failures = row?.locked_until ? 1 : (row?.failures_since_lock ?? 0) + 1
    const threshold = level === 0 ? INITIAL_FAILURES : FAILURES_PER_LEVEL

    if (failures < threshold) {
      await tx`
        INSERT INTO public.account_login_lockout (account_key, failures_since_lock, lock_level, updated_at)
        VALUES (${key}, ${failures}, ${level}, now())
        ON CONFLICT (account_key) DO UPDATE SET
          failures_since_lock = EXCLUDED.failures_since_lock, locked_until = NULL, updated_at = now()
      `
      return null
    }

    const nextLevel = level + 1
    const lockMinutes = INITIAL_LOCK_MINUTES * nextLevel
    const lockUntil = new Date(Date.now() + lockMinutes * 60_000)
    await tx`
      INSERT INTO public.account_login_lockout (account_key, failures_since_lock, lock_level, locked_until, updated_at)
      VALUES (${key}, 0, ${nextLevel}, ${lockUntil}, now())
      ON CONFLICT (account_key) DO UPDATE SET
        failures_since_lock = 0, lock_level = EXCLUDED.lock_level,
        locked_until = EXCLUDED.locked_until, updated_at = now()
    `
    return lockUntil
  })
}

export async function clearFailedLogins(identifier: string, scope = 'login') {
  const key = accountKey(scope, identifier)
  await sqlClient.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
    await tx`DELETE FROM public.account_login_lockout WHERE account_key = ${key}`
  })
}

export function lockoutMessage(lockedUntil: Date) {
  const minutes = Math.max(1, Math.ceil((lockedUntil.getTime() - Date.now()) / 60_000))
  return `Account temporarily locked after too many incorrect passwords. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`
}
