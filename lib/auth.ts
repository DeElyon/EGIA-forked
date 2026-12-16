import { createClient } from '@/utils/supabase/server'
import { cookies } from 'next/headers'
import { db } from './db'
import { resolveIdentities } from './auth/resolveIdentities'
import { isSuperAdminEmail, isSuperAdminUser } from './auth/super-admin'

async function getSessionImpl() {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)
  const { data: { user }, error } = await supabase.auth.getUser()

  if (error || !user || !user.id) {
    return null
  }

  const { data: { session } } = await supabase.auth.getSession()

  if (!user || !user.id) {
    return null
  }

  const userEmail = (user.email || '').trim().toLowerCase()
  const userIsSuperAdmin = await isSuperAdminUser(user.id) || await isSuperAdminEmail(userEmail)
  const applicationUserId = user.id

  let loginContext
  try {
    loginContext = await resolveIdentities(user.id, userEmail)
  } catch (err) {
    console.warn('resolveIdentities failed in getSessionImpl:', err)
    loginContext = {
      userId: applicationUserId,
      email: userEmail,
      fullName: user.user_metadata?.full_name || user.user_metadata?.name || 'User',
      identities: [],
    }
  }

  const activeIdentityId = user.user_metadata?.active_identity_id
  const matchedIdentity = activeIdentityId
    ? loginContext.identities?.find((i) => i.id === activeIdentityId)
    : null

  const primaryIdentity = matchedIdentity || loginContext.identities?.[0]
  // An authenticated account without a provisioned database identity has no
  // dashboard role. Never give it the student role as a fallback.
  let rawRole = (primaryIdentity?.role || 'NONE').toUpperCase()
  if (userIsSuperAdmin) {
    rawRole = 'SUPER_ADMIN'
  } else if (rawRole === 'SUPER_ADMIN') {
    rawRole = 'STUDENT'
  }
  const finalRole = rawRole
  const schoolId = primaryIdentity?.schoolId || null
  const adminLevel = primaryIdentity?.adminLevel || null

  // Roles are only ever granted by the registration, invitation and admin
  // provisioning flows. Never persist a role as a side effect of reading a
  // session; doing so could create conflicting roles for the same user.

  // Sync user_metadata if role or school_id in Supabase auth metadata is missing or out of sync
  if (
    user.user_metadata?.role?.toUpperCase() !== finalRole ||
    (schoolId && user.user_metadata?.school_id !== schoolId)
  ) {
    try {
      await supabase.auth.updateUser({
        data: {
          ...user.user_metadata,
          role: finalRole,
          school_id: schoolId,
          admin_level: adminLevel,
        },
      })
    } catch {
      // ignore user metadata sync error
    }
  }

  return {
    ...(session || {}),
    access_token: session?.access_token || '',
    token_type: session?.token_type || 'bearer',
    user: {
      ...user,
      id: applicationUserId,
      email: user.email || '',
      name: user.user_metadata?.full_name || user.user_metadata?.name || loginContext.fullName || 'User',
      role: finalRole,
      adminLevel,
      schoolId,
      department: primaryIdentity?.department || null,
    }
  }
}

async function getUserImpl() {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return null
  }

  const userEmail = (user.email || '').trim().toLowerCase()
  const userIsSuperAdmin = await isSuperAdminUser(user.id) || await isSuperAdminEmail(userEmail)
  const applicationUserId = user.id

  let loginContext
  try {
    loginContext = await resolveIdentities(user.id, userEmail)
  } catch (err) {
    console.warn('resolveIdentities failed in getUserImpl:', err)
    loginContext = {
      userId: applicationUserId,
      email: userEmail,
      fullName: user.user_metadata?.full_name || user.user_metadata?.name || 'User',
      identities: [],
    }
  }

  const activeIdentityId = user.user_metadata?.active_identity_id
  const matchedIdentity = activeIdentityId
    ? loginContext.identities?.find((i) => i.id === activeIdentityId)
    : null

  const primaryIdentity = matchedIdentity || loginContext.identities?.[0]
  // An authenticated account without a provisioned database identity has no
  // dashboard role. Never give it the student role as a fallback.
  let rawRole = (primaryIdentity?.role || 'NONE').toUpperCase()
  if (userIsSuperAdmin) {
    rawRole = 'SUPER_ADMIN'
  } else if (rawRole === 'SUPER_ADMIN') {
    rawRole = 'STUDENT'
  }
  const finalRole = rawRole
  const schoolId = primaryIdentity?.schoolId || null
  const adminLevel = primaryIdentity?.adminLevel || null

  return {
    ...user,
    id: applicationUserId,
    role: finalRole,
    adminLevel,
    schoolId,
    department: primaryIdentity?.department || null,
  }
}

/**
 * Authoritatively resolves user schoolId strictly from database records,
 * preventing any reliance on client-provided or browser-manipulable schoolId values.
 */
export async function getAuthoritativeSchoolId(userId: string): Promise<string | null> {
  if (!userId) return null
  try {
    const { user: userTable } = await import('@/lib/db/schema')
    const { eq } = await import('drizzle-orm')
    const rows = await db
      .select({ schoolId: userTable.schoolId })
      .from(userTable)
      .where(eq(userTable.id, userId))
      .limit(1)

    return rows.length > 0 ? rows[0].schoolId : null
  } catch (err) {
    console.warn('[auth] getAuthoritativeSchoolId query failed:', err)
    return null
  }
}

export const auth = Object.assign(
  async () => getSessionImpl(),
  {
    getSession: getSessionImpl,
    getUser: getUserImpl,
    getAuthoritativeSchoolId
  }
)
