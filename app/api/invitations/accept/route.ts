import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { invitations, user as userTable, userRole, teacher, parent, student } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'
import { randomUUID, createHash } from 'crypto'
import { generateAdmissionNumber, generateStaffId } from '@/lib/id'
import { rateLimit } from '@/lib/rate-limit'
import { isAllowedInvitationRole, validateRegistrationPassword } from '@/lib/auth/portal-role-policy'
import { getTrustedClientIp } from '@/lib/auth/trusted-client-ip'
import { safeErrorMessage } from '@/lib/user-facing-error'

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken.trim()).digest('hex')
}

function cleanName(value: unknown, fallback: string) {
  const text = typeof value === 'string' ? value.trim().slice(0, 80) : ''
  return text || fallback
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
    }
    const { token, password, name, firstName, lastName, gender } = body as Record<string, unknown>

    if (typeof token !== 'string' || !token.trim() || token.length > 256) {
      return NextResponse.json({ error: 'A valid invitation token is required.' }, { status: 400 })
    }
    const passwordError = validateRegistrationPassword(password)
    if (passwordError) {
      return NextResponse.json({ error: passwordError }, { status: 400 })
    }

    const ip = getTrustedClientIp(req.headers)
    const ipLimit = ip ? rateLimit(`invite-accept:ip:${ip}`, 10, 15 * 60) : null
    const tokenLimit = rateLimit(`invite-accept:token:${hashToken(token).slice(0, 32)}`, 8, 15 * 60)
    if ((ipLimit && !ipLimit.allowed) || !tokenLimit.allowed) {
      return NextResponse.json({ error: 'Too many attempts. Please wait and try again.' }, { status: 429 })
    }

    const hashedToken = hashToken(token)
    const now = new Date()

    // Query invitation by hashed or legacy raw token
    let records = await db.select().from(invitations).where(
      and(
        eq(invitations.token, hashedToken),
        eq(invitations.status, 'PENDING')
      )
    )

    if (records.length === 0) {
      records = await db.select().from(invitations).where(
        and(
          eq(invitations.token, token.trim()),
          eq(invitations.status, 'PENDING')
        )
      )
    }

    if (records.length === 0) {
      return NextResponse.json({ error: 'Invalid or already accepted invitation token.' }, { status: 400 })
    }

    const invitation = records[0]
    if (new Date(invitation.expiresAt) < now) {
      await db.update(invitations).set({ status: 'EXPIRED' }).where(eq(invitations.id, invitation.id))
      return NextResponse.json({ error: 'Invitation token has expired.' }, { status: 400 })
    }

    // Require invitation email directly to prevent arbitrary body overrides
    const email = invitation.email ? invitation.email.trim().toLowerCase() : ''
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'This invitation is missing a valid verified email address.' }, { status: 400 })
    }

    // Only roles that can legitimately be invited may be granted. Anything else
    // (including ADMIN/SUPER_ADMIN) is rejected outright.
    const requestedRole = String(invitation.role || 'TEACHER').toUpperCase()
    if (!isAllowedInvitationRole(requestedRole)) {
      return NextResponse.json({ error: 'This invitation contains an invalid role.' }, { status: 400 })
    }
    const userRoleType = requestedRole
    const displayName = cleanName(name, `${cleanName(firstName, 'Invited')} ${cleanName(lastName, 'User')}`)
    const secret = password as string
    let userId = randomUUID() as `${string}-${string}-${string}-${string}-${string}`

    const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    if (!secretKey || !supabaseUrl) {
      return NextResponse.json({ error: 'Account setup is temporarily unavailable. Please contact support.' }, { status: 503 })
    }
    if (secretKey) {
      const { createClient: createSupabaseAdminClient } = await import('@supabase/supabase-js')
      const adminClient = createSupabaseAdminClient(supabaseUrl, secretKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })

      const authRes = await adminClient.auth.admin.createUser({
        id: userId,
        email,
        password: secret,
        email_confirm: true,
        user_metadata: {
          full_name: displayName,
          role: userRoleType,
          school_id: invitation.schoolId,
        },
      })

      if (authRes.error || !authRes.data?.user?.id) {
        console.error('Supabase Auth error during invitation creation:', authRes.error)
        return NextResponse.json(
          { error: 'Account setup failed with authentication provider. Please try again or contact support.' },
          { status: 400 }
        )
      }
      userId = authRes.data.user.id as `${string}-${string}-${string}-${string}-${string}`
    }

    return await db.transaction(async (tx) => {
      // Atomic claim of pending invitation
      const claimed = await tx.update(invitations)
        .set({ status: 'ACCEPTED' })
        .where(and(eq(invitations.id, invitation.id), eq(invitations.status, 'PENDING')))
        .returning()

      if (!claimed.length) {
        throw new Error('Invitation was already claimed or updated concurrently.')
      }

      await tx.insert(userTable).values({
        id: userId,
        email,
        name: displayName,
        schoolId: invitation.schoolId,
        createdAt: now,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: userTable.id,
        set: { updatedAt: now }
      })

      await tx.insert(userRole).values({
        id: randomUUID(),
        userId,
        role: userRoleType
      }).onConflictDoNothing()

      if (userRoleType === 'TEACHER') {
        await tx.insert(teacher).values({
          id: randomUUID(),
          userId,
          schoolId: invitation.schoolId,
          firstName: cleanName(firstName, 'Teacher'),
          lastName: cleanName(lastName, 'Staff'),
          gender: gender === 'Female' ? 'Female' : 'Male',
          staffCode: generateStaffId(),
          status: 'ACTIVE'
        } as any)
      } else if (userRoleType === 'PARENT') {
        await tx.insert(parent).values({
          id: randomUUID(),
          userId,
          schoolId: invitation.schoolId,
          firstName: cleanName(firstName, 'Parent'),
          lastName: cleanName(lastName, 'Guardian'),
          gender: gender === 'Female' ? 'Female' : 'Male',
          phoneNumber: invitation.phone || null
        } as any)
      } else if (userRoleType === 'STUDENT') {
        await tx.insert(student).values({
          id: randomUUID(),
          userId,
          schoolId: invitation.schoolId,
          firstName: cleanName(firstName, 'Student'),
          lastName: cleanName(lastName, 'Pupil'),
          gender: gender === 'Female' ? 'Female' : 'Male',
          class: 'JSS1',
          admissionNumber: generateAdmissionNumber('JSS1'),
          registrationStatus: 'ACTIVE'
        } as any)
      }

      return NextResponse.json({
        success: true,
        message: 'Invitation accepted successfully! You can now log in.',
        role: userRoleType
      })
    })
  } catch (error: any) {
    console.error('Error accepting invitation:', error)
    return NextResponse.json({ error: safeErrorMessage(error, 'The invitation could not be accepted. Please try again.') }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url)
    const token = searchParams.get('token')

    if (!token) {
      return NextResponse.json({ error: 'Token is required.' }, { status: 400 })
    }

    const hashedToken = hashToken(token)
    let records = await db.select().from(invitations).where(eq(invitations.token, hashedToken))
    if (records.length === 0) {
      records = await db.select().from(invitations).where(eq(invitations.token, token.trim()))
    }

    if (records.length === 0) {
      return NextResponse.json({ error: 'Invitation not found.' }, { status: 404 })
    }

    const inv = records[0]

    return NextResponse.json({
      success: true,
      invitation: {
        id: inv.id,
        email: inv.email,
        role: inv.role,
        status: inv.status,
        expiresAt: inv.expiresAt,
      }
    })
  } catch (error: any) {
    return NextResponse.json({ error: safeErrorMessage(error, 'Invitation details could not be loaded. Please try again.') }, { status: 500 })
  }
}
