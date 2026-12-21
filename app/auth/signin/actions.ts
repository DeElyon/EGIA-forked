'use server'

import { createClient } from '@/utils/supabase/server'
import { cookies, headers } from 'next/headers'
import { db } from '@/lib/db'
import { user as userTable, userRole as userRoleTable, teacher, student, schoolRegistrationApplication as schoolAppTable } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { resolveIdentities, UserIdentity } from '@/lib/auth/resolveIdentities'
import { createClient as createSupabaseAdminClient } from '@supabase/supabase-js'
import { getSupabaseSecretKey, getSupabaseUrl } from '@/utils/supabase/config'
import { sendPushNotification } from '@/lib/services/notifications'
import { isSuperAdminEmail, isSuperAdminUser } from '@/lib/auth/super-admin'
import { rateLimit } from '@/lib/rate-limit'
import { getTrustedClientIp } from '@/lib/auth/trusted-client-ip'
import { clearFailedLogins, getAccountLockout, lockoutMessage, recordFailedLogin } from '@/lib/auth/account-lockout'

function authAdminClient() {
  const secretKey = getSupabaseSecretKey()
  if (!secretKey) return null

  return createSupabaseAdminClient(getSupabaseUrl(), secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

async function getRequestIp() {
  try {
    const headerStore = await headers()
    return getTrustedClientIp(headerStore) || 'account-only'
  } catch {
    return 'unknown'
  }
}

export async function signInAction(emailInput: string, passwordInput: string, loginMode: 'standard' | 'superadmin' = 'standard') {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)

  const inputIdentifier = String(emailInput ?? '').trim()
  let resolvedEmail = inputIdentifier.toLowerCase()

  if (!inputIdentifier || typeof passwordInput !== 'string' || !passwordInput || passwordInput.length > 256) {
    return { success: false, error: 'Invalid credentials or account not found.' }
  }

  const ip = await getRequestIp()
  const loginLimit = rateLimit(`signin:${resolvedEmail || inputIdentifier.toLowerCase()}:${ip}`, 10, 5 * 60)
  if (!loginLimit.allowed) {
    return { success: false, error: 'Too many sign-in attempts. Please wait a few minutes and try again.' }
  }

  // Support real-time login via exact Staff ID or Admission Number using eq
  if (!resolvedEmail.includes('@')) {
    const cleanId = inputIdentifier.trim().toUpperCase()

    // 1. Check teacher staff code with exact match eq
    const teacherMatch = await db
      .select({ email: userTable.email, userId: teacher.userId })
      .from(teacher)
      .innerJoin(userTable, eq(teacher.userId, userTable.id))
      .where(eq(teacher.staffCode, cleanId))
      .limit(1)

    if (teacherMatch[0]?.email) {
      resolvedEmail = teacherMatch[0].email
    } else {
      // Direct teacher check
      const directTeacher = await db
        .select({ userId: teacher.userId, staffCode: teacher.staffCode })
        .from(teacher)
        .where(eq(teacher.staffCode, cleanId))
        .limit(1)

      if (directTeacher[0]?.userId) {
        const uRec = await db.select({ email: userTable.email }).from(userTable).where(eq(userTable.id, directTeacher[0].userId)).limit(1)
        if (uRec[0]?.email) resolvedEmail = uRec[0].email
      }
    }

    if (!resolvedEmail || !resolvedEmail.includes('@')) {
      // 2. Check student admission number with exact match eq
      const studentMatch = await db
        .select({ email: userTable.email, userId: student.userId })
        .from(student)
        .innerJoin(userTable, eq(student.userId, userTable.id))
        .where(eq(student.admissionNumber, cleanId))
        .limit(1)

      if (studentMatch[0]?.email) {
        resolvedEmail = studentMatch[0].email
      } else {
        // Direct student check
        const directStudent = await db
          .select({ userId: student.userId, admissionNumber: student.admissionNumber })
          .from(student)
          .where(eq(student.admissionNumber, cleanId))
          .limit(1)

        if (directStudent[0]?.userId) {
          const uRec = await db.select({ email: userTable.email }).from(userTable).where(eq(userTable.id, directStudent[0].userId)).limit(1)
          if (uRec[0]?.email) resolvedEmail = uRec[0].email
        }
      }
    }

    if (!resolvedEmail || !resolvedEmail.includes('@')) {
      return {
        success: false,
        error: 'Invalid credentials or account not found.',
      }
    }
  }

  const isSuperAdmin = await isSuperAdminEmail(resolvedEmail)

  const lockedUntil = await getAccountLockout(resolvedEmail)
  if (lockedUntil) {
    return { success: false, error: lockoutMessage(lockedUntil), lockedUntil: lockedUntil.toISOString() }
  }

  if (loginMode === 'standard' && isSuperAdmin) {
    return {
      success: false,
      error: 'Super Admin account must authenticate via the Super Admin login tab. Please switch tabs to sign in.',
    }
  }

  if (loginMode === 'superadmin' && !isSuperAdmin) {
    return {
      success: false,
      error: 'Super Admin portal access is strictly restricted to authorized Super Admin accounts.',
    }
  }

  // Authenticate user via Supabase Auth. Never create or overwrite an account
  // password here: a failed sign-in must only fail.
  const { data, error } = await supabase.auth.signInWithPassword({
    email: resolvedEmail,
    password: passwordInput,
  })

  if (error || !data?.user) {
    const newLock = await recordFailedLogin(resolvedEmail)
    if (newLock) {
      return { success: false, error: lockoutMessage(newLock), lockedUntil: newLock.toISOString() }
    }
    return { success: false, error: 'Invalid credentials or account not found.' }
  }

  await clearFailedLogins(resolvedEmail)

  const pendingSchoolApplication = await db.query.schoolRegistrationApplication.findFirst({
    where: eq(schoolAppTable.applicantEmail, resolvedEmail),
    columns: { approvalStatus: true },
  })
  if (pendingSchoolApplication && pendingSchoolApplication.approvalStatus !== 'APPROVED') {
    return { success: true, redirectTo: '/registration-waiting-room' }
  }

  try {
    const userEmail = (data.user.email || resolvedEmail).toLowerCase()
    const userIsSuperAdmin = await isSuperAdminUser(data.user.id) || await isSuperAdminEmail(userEmail)

    // Ensure public.user record exists for authenticated Supabase user
    let existingUser = await db.query.user.findFirst({
      where: eq(userTable.id, data.user.id),
    })

    if (!existingUser) {
      const userName = data.user.user_metadata?.name || userEmail.split('@')[0] || 'User'

      await db.insert(userTable).values({
        id: data.user.id,
        email: userEmail,
        name: userName,
        schoolId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }).onConflictDoNothing()

      // Do not grant a portal role here. Roles are provisioned by registration,
      // invitation or administrator flows only; self-provisioned Supabase Auth
      // accounts must not receive a dashboard identity automatically.
      existingUser = await db.query.user.findFirst({
        where: eq(userTable.id, data.user.id),
      })
    }

    if (existingUser?.mustChangePassword && !userIsSuperAdmin) {
      return { success: true, mustChangePassword: true as const }
    }

    if (userIsSuperAdmin) {
      await db.insert(userRoleTable).values({
        id: crypto.randomUUID(),
        userId: data.user.id,
        role: 'SUPER_ADMIN',
        createdAt: new Date(),
      }).onConflictDoNothing()

      try {
        await supabase.auth.updateUser({
          data: {
            ...data.user.user_metadata,
            role: 'SUPER_ADMIN',
            active_identity_id: `super_admin_${data.user.id}`,
            school_id: null,
          }
        })
      } catch (e) {
        console.warn('Failed to sync super admin metadata:', e)
      }

      // Keep the server-owned role claim aligned with the provisioned identity.
      const adminClient = authAdminClient()
      if (adminClient) {
        try {
          await adminClient.auth.admin.updateUserById(data.user.id, {
            app_metadata: {
              ...data.user.app_metadata,
              role: 'SUPER_ADMIN',
              school_id: null,
            },
          })
        } catch (e) {
          console.warn('Failed to sync super admin app metadata:', e)
        }
      }

      const superAdminIdentity: UserIdentity = {
        id: `super_admin_${data.user.id}`,
        role: 'SUPER_ADMIN',
        schoolId: null,
        schoolName: 'System Core',
        contextLine: 'Global Platform Administrator',
        redirectUrl: '/dashboard/super-admin/overview',
      }

      return {
        success: true,
        redirectTo: '/dashboard/super-admin/overview',
        context: {
          userId: data.user.id,
          email: userEmail,
          fullName: data.user.user_metadata?.name || existingUser?.name || 'Super Admin',
          lastIdentityId: superAdminIdentity.id,
          identities: [superAdminIdentity],
        },
      }
    }

    const loginContext = await resolveIdentities(data.user.id, userEmail)

    // Filter identities to prevent unauthorized users from acquiring SUPER_ADMIN identity
    loginContext.identities = loginContext.identities.filter(identity => {
      if (identity.role === 'SUPER_ADMIN' && !userIsSuperAdmin) {
        return false
      }
      return true
    })

    if (!loginContext.identities || loginContext.identities.length === 0) {
      // No database role means no portal. Never infer a role from client
      // writable metadata, and never auto-grant one during sign-in.
      await supabase.auth.signOut()
      return {
        success: false,
        error: 'This account is not linked to a portal yet. Contact your school administrator.',
      }
    }

    // Transmit FCM push notification alert informing registered device of login event
    try {
      await sendPushNotification({
        userId: data.user.id,
        title: 'Login Security Alert',
        body: 'Your account was just logged into from a browser device.',
        type: 'LOGIN_ALERT',
        eventKey: `login_${data.user.id}_${Date.now()}`,
      })
    } catch (pushErr) {
      console.warn('FCM login notification dispatch error:', pushErr)
    }

    return {
      success: true,
      context: loginContext,
    }
  } catch (err: unknown) {
    console.error('Login identity resolution failed:', err)
    await supabase.auth.signOut().catch(() => undefined)
    // Fail closed instead of fabricating an identity when role resolution
    // fails.
    return {
      success: false,
      error: 'Sign-in could not be completed. Please try again.',
    }
  }
}

export async function activateIdentityAction(identityId: string, remember: boolean = false) {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)

  const { data: { user }, error: userError } = await supabase.auth.getUser()

  if (userError || !user) {
    return { success: false, error: 'Unauthorized session.' }
  }

  const userEmail = (user.email || '').trim().toLowerCase()
  const userIsSuperAdmin = await isSuperAdminUser(user.id) || await isSuperAdminEmail(userEmail)
  const account = await db.query.user.findFirst({
    where: eq(userTable.id, user.id),
    columns: { mustChangePassword: true },
  })
  if (account?.mustChangePassword && !userIsSuperAdmin) {
    return { success: true, redirectTo: '/auth/change-password' }
  }

  const loginContext = await resolveIdentities(user.id, userEmail)
  let matchedIdentity = loginContext.identities.find((i) => i.id === identityId)

  if (!matchedIdentity && userIsSuperAdmin) {
    matchedIdentity = {
      id: `super_admin_${user.id}`,
      role: 'SUPER_ADMIN',
      schoolId: null,
      schoolName: 'System Core',
      contextLine: 'Global Platform Administrator',
      redirectUrl: '/dashboard/super-admin/overview',
    }
  }

  if (!matchedIdentity) {
    return { success: false, error: 'Invalid identity selection.' }
  }

  const newMetadata = {
    ...user.user_metadata,
    active_identity_id: matchedIdentity.id,
    role: matchedIdentity.role,
    school_id: matchedIdentity.schoolId,
    admin_level: matchedIdentity.adminLevel || null,
    department: matchedIdentity.department || null,
  }

  try {
    await supabase.auth.updateUser({
      data: newMetadata,
    })
  } catch (updateErr) {
    console.warn('Failed to update user session metadata via user client:', updateErr)
  }

  const adminClient = authAdminClient()
  if (adminClient) {
    try {
      // Keep the server-owned role claim aligned with the selected database
      // identity. Dashboard layouts still authorize from database identities.
      await adminClient.auth.admin.updateUserById(user.id, {
        user_metadata: newMetadata,
        app_metadata: {
          ...user.app_metadata,
          role: matchedIdentity.role,
          school_id: matchedIdentity.schoolId,
        },
      })
    } catch (adminErr) {
      console.warn('Failed to update active identity in Supabase Auth Admin:', adminErr)
    }
  }

  // Refresh after both metadata updates so the browser receives one session
  // containing the newly activated identity.
  try {
    await supabase.auth.refreshSession()
  } catch (refreshErr) {
    console.warn('Failed to refresh session after identity activation:', refreshErr)
  }

  if (remember) {
    try {
      await db
        .update(userTable)
        .set({
          lastIdentityId: matchedIdentity.id,
          lastIdentityAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(userTable.id, user.id))
    } catch (dbErr) {
      console.warn('Failed to update last_identity_id on public.user:', dbErr)
    }
  }

  return {
    success: true,
    redirectTo: matchedIdentity.redirectUrl,
    identity: matchedIdentity,
  }
}

export async function switchIdentityAction(identityId: string) {
  const res = await activateIdentityAction(identityId, true)
  return res
}
