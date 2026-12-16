/**
 * Pure, framework-free policy helpers used by authentication and registration
 * entry points. Keeping these in one place makes the security rules easy to
 * test and prevents them drifting between sign-in, registration and invitation
 * flows.
 */

export const PORTAL_ROLES = ['TEACHER', 'PARENT', 'ADMIN', 'SCHOOL_ADMIN', 'SUPER_ADMIN'] as const
export type PortalRole = (typeof PORTAL_ROLES)[number]

export const ALLOWED_INVITATION_ROLES = ['TEACHER', 'PARENT', 'STUDENT'] as const
export type InvitationRole = (typeof ALLOWED_INVITATION_ROLES)[number]

export function normalizeEmail(email: unknown): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : ''
}

export function isValidEmail(email: unknown): boolean {
  const value = normalizeEmail(email)
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

/**
 * Only the database may grant privileged identities. Client supplied metadata
 * is never enough to become an administrator.
 */
export function resolveDefaultPortalRole(isSuperAdmin: boolean): 'SUPER_ADMIN' | 'STUDENT' {
  return isSuperAdmin ? 'SUPER_ADMIN' : 'STUDENT'
}

/**
 * Compares the portal the user selected against the role stored in the
 * database. `ADMIN` remains the persisted role for school administrators, so it
 * may use the SCHOOL_ADMIN portal; the reverse is not true.
 */
export function portalRoleMatches(selectedRole: unknown, storedRole: unknown): boolean {
  const selected = String(selectedRole ?? '').trim().toUpperCase()
  const stored = String(storedRole ?? '').trim().toUpperCase()
  if (!selected || !stored) return false

  if (selected === 'SUPER_ADMIN') return stored === 'SUPER_ADMIN'
  if (selected === 'SCHOOL_ADMIN') return stored === 'ADMIN' || stored === 'SCHOOL_ADMIN'
  return selected === stored
}

export function isAllowedInvitationRole(role: unknown): role is InvitationRole {
  return ALLOWED_INVITATION_ROLES.includes(String(role ?? '').trim().toUpperCase() as InvitationRole)
}

/** Registration passwords are capped so a hostile client cannot force large hashes. */
export function validateRegistrationPassword(password: unknown): string | null {
  if (typeof password !== 'string' || password.length === 0) {
    return 'A password is required.'
  }
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.'
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.'
  }
  return null
}

/**
 * Proof-of-address documents are uploaded to Supabase Storage. Reject
 * javascript:/data: URLs and arbitrary third-party origins before persisting a
 * client supplied URL.
 */
export function isSafeUploadUrl(url: unknown, allowedHosts: string[] = []): boolean {
  if (typeof url !== 'string' || !url.trim()) return false
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:') return false
  if (parsed.username || parsed.password) return false
  if (parsed.port && parsed.port !== '443') return false
  if (parsed.hash) return false
  if (allowedHosts.length === 0) return true
  return allowedHosts.some((host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`))
}

export function normalizeAdminLevel(level: unknown): string {
  const value = String(level ?? '').trim().toUpperCase()
  const allowed = new Set([
    'PRIMARY_ADMIN',
    'VICE_PRINCIPAL_ACADEMICS',
    'VICE_PRINCIPAL_ADMIN',
    'HOD_SCIENCE',
    'HOD_ARTS',
    'HOD_COMMERCIAL',
  ])
  return allowed.has(value) ? value : 'PRIMARY_ADMIN'
}

/**
 * A parent may only be linked to a ward that belongs to the same school and is
 * not already claimed by another parent. This is the tenant boundary for
 * self-service staff-as-parent registration.
 */
export function canLinkWard(params: {
  wardSchoolId: string | null | undefined
  actorSchoolId: string | null | undefined
  wardParentId: string | null | undefined
}): boolean {
  if (!params.actorSchoolId || !params.wardSchoolId) return false
  if (params.wardSchoolId !== params.actorSchoolId) return false
  return !params.wardParentId
}
