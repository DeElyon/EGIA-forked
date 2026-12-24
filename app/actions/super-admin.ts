'use server'

import { db } from '@/lib/db'
import { school, user, userRole, student, teacher, parent, assessment, notification, schoolRegistrationApplication, schoolAdminRoles, auditLog, schoolDeletionRequest } from '@/lib/db/schema'
import { eq, sql, desc, inArray, and } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { auth } from '@/lib/auth'
import { randomUUID } from 'crypto'
import { sanitizeServerError } from '@/lib/errors'
import { isSuperAdminEmail, isSuperAdminUser } from '@/lib/auth/super-admin'
import { generateTemporaryPassword } from '@/lib/onboarding-credentials'
import { sendSchoolApprovalEmailOnce } from '@/lib/school-approval-email'
import { handleCBTDecision } from '@/app/actions/admin-cbt'
import { verifyPaystackPayment as serviceVerifyPaystackPayment } from '@/lib/payments/service'
import { getSupabaseSecretKey, getSupabaseUrl } from '@/utils/supabase/config'
import { invalidateCacheKey } from '@/lib/cache'

async function checkSuperAdminPermission() {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Unauthorized: Session required.')

  const userIsSuperAdmin = session.user.role === 'SUPER_ADMIN' ||
    await isSuperAdminUser(session.user.id) ||
    await isSuperAdminEmail(session.user.email)

  if (!userIsSuperAdmin) {
    throw new Error('Forbidden: This account is not authorized for Super Admin access.')
  }

  return session.user
}

export async function requestSchoolAccountDeletionAction(confirmationName: string, reason: string) {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Sign in to request school account deletion.')
  const role = session.user.role.toUpperCase()
  if (!['ADMIN', 'SCHOOL_ADMIN'].includes(role)) throw new Error('Only a school administrator can request school account deletion.')
  const userRecord = await db.query.user.findFirst({ where: eq(user.id, session.user.id) })
  const schoolId = userRecord?.schoolId || session.user.schoolId
  if (!schoolId) throw new Error('Your school assignment could not be verified.')
  if (role === 'SCHOOL_ADMIN') {
    const adminRole = await db.query.schoolAdminRoles.findFirst({
      where: and(eq(schoolAdminRoles.userId, session.user.id), eq(schoolAdminRoles.schoolId, schoolId), eq(schoolAdminRoles.isActive, true)),
    })
    if (!adminRole || adminRole.level !== 'PRIMARY_ADMIN') throw new Error('Only the Primary Administrator can request account deletion.')
  }
  const schoolRecord = await db.query.school.findFirst({ where: eq(school.id, schoolId) })
  if (!schoolRecord) throw new Error('School account not found.')
  if (confirmationName.trim() !== schoolRecord.name) throw new Error('Type the full school name exactly to confirm.')
  const cleanReason = reason.trim()
  if (cleanReason.length < 10 || cleanReason.length > 2000) throw new Error('Explain the reason in 10 to 2,000 characters.')
  const existing = await db.query.schoolDeletionRequest.findFirst({
    where: and(eq(schoolDeletionRequest.schoolId, schoolId), inArray(schoolDeletionRequest.status, ['PENDING', 'PROCESSING', 'FAILED'])),
  })
  if (existing) throw new Error('A school deletion request is already awaiting Super Admin review.')
  const request = {
    id: randomUUID(), schoolId, schoolName: schoolRecord.name, requestedBy: session.user.id,
    requesterEmail: session.user.email || schoolRecord.adminEmail, reason: cleanReason,
    previousPaymentStatus: schoolRecord.paymentStatus,
    status: 'PENDING', createdAt: new Date(), updatedAt: new Date(),
  }
  await db.transaction(async (tx) => {
    await tx.insert(schoolDeletionRequest).values(request)
    await tx.update(school).set({ paymentStatus: 'DELETION_PENDING', updatedAt: new Date() }).where(eq(school.id, schoolId))
  })
  invalidateCacheKey('super-admin:overview-stats')
  revalidatePath('/dashboard/admin/settings/general')
  revalidatePath('/dashboard/super-admin/schools')
  return { success: true, requestId: request.id }
}

export async function getMySchoolDeletionRequestAction() {
  const session = await auth.getSession()
  if (!session?.user || !['ADMIN', 'SCHOOL_ADMIN'].includes(session.user.role.toUpperCase())) return null
  const record = await db.query.user.findFirst({ where: eq(user.id, session.user.id), columns: { schoolId: true } })
  if (!record?.schoolId) return null
  if (session.user.role.toUpperCase() === 'SCHOOL_ADMIN') {
    const role = await db.query.schoolAdminRoles.findFirst({
      where: and(eq(schoolAdminRoles.userId, session.user.id), eq(schoolAdminRoles.schoolId, record.schoolId), eq(schoolAdminRoles.isActive, true)),
      columns: { level: true },
    })
    if (role?.level !== 'PRIMARY_ADMIN') return { id: '', schoolName: '', status: 'NOT_ALLOWED', reason: '', failureReason: null }
  }
  return db.query.schoolDeletionRequest.findFirst({
    where: and(eq(schoolDeletionRequest.schoolId, record.schoolId), inArray(schoolDeletionRequest.status, ['PENDING', 'PROCESSING', 'FAILED'])),
    columns: { id: true, schoolName: true, status: true, reason: true, createdAt: true, failureReason: true },
  })
}

export async function getSchoolDeletionRequestsAction() {
  await checkSuperAdminPermission()
  return db.query.schoolDeletionRequest.findMany({
    where: inArray(schoolDeletionRequest.status, ['PENDING', 'PROCESSING', 'FAILED']),
    orderBy: [desc(schoolDeletionRequest.createdAt)], limit: 100,
  })
}

export async function rejectSchoolDeletionRequestAction(requestId: string) {
  const actor = await checkSuperAdminPermission()
  const request = await db.query.schoolDeletionRequest.findFirst({ where: eq(schoolDeletionRequest.id, requestId) })
  if (!request || !request.schoolId || !['PENDING', 'FAILED'].includes(request.status)) throw new Error('This school deletion request is unavailable.')
  await db.transaction(async (tx) => {
    const [updated] = await tx.update(schoolDeletionRequest)
      .set({ status: 'REJECTED', updatedAt: new Date() })
      .where(and(eq(schoolDeletionRequest.id, requestId), inArray(schoolDeletionRequest.status, ['PENDING', 'FAILED'])))
      .returning({ id: schoolDeletionRequest.id })
    if (!updated) throw new Error('Another administrator has already processed this request.')
    await tx.update(school).set({ paymentStatus: request.previousPaymentStatus, updatedAt: new Date() }).where(eq(school.id, request.schoolId!))
    await tx.insert(auditLog).values({
      id: randomUUID(), userId: actor.id, action: 'SCHOOL_DELETION_REQUEST_REJECTED', resource: 'school',
      resourceId: request.schoolId, details: { schoolName: request.schoolName, reason: request.reason }, createdAt: new Date(),
    })
  })
  invalidateCacheKey('super-admin:overview-stats')
  revalidatePath('/dashboard/super-admin/schools')
  return { success: true }
}

export async function processSchoolDeletionRequestAction(requestId: string, confirmationName: string) {
  const actor = await checkSuperAdminPermission()
  const request = await db.query.schoolDeletionRequest.findFirst({ where: eq(schoolDeletionRequest.id, requestId) })
  if (!request || !request.schoolId || !['PENDING', 'FAILED'].includes(request.status)) throw new Error('This school deletion request is unavailable.')
  if (confirmationName.trim() !== request.schoolName) throw new Error('Type the school name exactly to confirm deletion.')
  const claim = await db.update(schoolDeletionRequest).set({ status: 'PROCESSING', failureReason: null, updatedAt: new Date() })
    .where(and(eq(schoolDeletionRequest.id, requestId), inArray(schoolDeletionRequest.status, ['PENDING', 'FAILED'])))
    .returning({ id: schoolDeletionRequest.id })
  if (!claim.length) throw new Error('Another administrator is already processing this request.')
  const serviceKey = getSupabaseSecretKey()
  if (!serviceKey) {
    await db.update(schoolDeletionRequest).set({ status: 'FAILED', failureReason: 'Supabase Auth service key is unavailable.', updatedAt: new Date() }).where(eq(schoolDeletionRequest.id, requestId))
    throw new Error('School deletion is paused because Supabase Auth administration is unavailable.')
  }
  try {
  const [students, teachers, parents, admins, schoolUsers, superAdminRoles] = await Promise.all([
    db.query.student.findMany({ where: eq(student.schoolId, request.schoolId), columns: { userId: true } }),
    db.query.teacher.findMany({ where: eq(teacher.schoolId, request.schoolId), columns: { userId: true } }),
    db.query.parent.findMany({ where: eq(parent.schoolId, request.schoolId), columns: { userId: true } }),
    db.query.schoolAdminRoles.findMany({ where: eq(schoolAdminRoles.schoolId, request.schoolId), columns: { userId: true } }),
    db.query.user.findMany({ where: eq(user.schoolId, request.schoolId), columns: { id: true } }),
    db.query.userRole.findMany({ where: eq(userRole.role, 'SUPER_ADMIN'), columns: { userId: true } }),
  ])
  const protectedSuperAdmins = new Set(superAdminRoles.map((item) => item.userId))
  const linkedUserIds = [...new Set([
    ...schoolUsers.map((item) => item.id), ...students.map((item) => item.userId),
    ...teachers.map((item) => item.userId), ...parents.map((item) => item.userId), ...admins.map((item) => item.userId),
  ].filter((id): id is string => typeof id === 'string'))]
  const protectedSchoolAdmins = linkedUserIds.filter((id) => protectedSuperAdmins.has(id))
  const userIds = linkedUserIds.filter((id) => !protectedSuperAdmins.has(id))
  const { createClient } = await import('@supabase/supabase-js')
  const supabaseAdmin = createClient(getSupabaseUrl(), serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
    for (const userId of userIds) {
      const lookup = await supabaseAdmin.auth.admin.getUserById(userId)
      if (lookup.error && lookup.error.status !== 404 && lookup.error.code !== 'user_not_found') throw lookup.error
      if (lookup.data.user) {
        const deleted = await supabaseAdmin.auth.admin.deleteUser(userId)
        if (deleted.error) throw deleted.error
      }
    }
    await db.transaction(async (tx) => {
      if (protectedSchoolAdmins.length) {
        await tx.update(user).set({ schoolId: null, updatedAt: new Date() }).where(inArray(user.id, protectedSchoolAdmins))
      }
      await tx.delete(school).where(eq(school.id, request.schoolId!))
      await tx.insert(auditLog).values({
        id: randomUUID(), userId: actor.id, action: 'SCHOOL_ACCOUNT_DELETED', resource: 'school',
        resourceId: request.schoolId, details: { schoolName: request.schoolName, reason: request.reason, affectedUsers: userIds.length },
        createdAt: new Date(),
      })
      await tx.update(schoolDeletionRequest).set({ status: 'COMPLETED', schoolId: null, updatedAt: new Date() }).where(eq(schoolDeletionRequest.id, requestId))
    })
    invalidateCacheKey('super-admin:overview-stats')
    revalidatePath('/dashboard/super-admin/schools')
    revalidatePath('/dashboard/admin/settings/general')
    return { success: true, deletedUsers: userIds.length }
  } catch (error) {
    const requestIdForError = randomUUID()
    await db.update(schoolDeletionRequest).set({ status: 'FAILED', failureReason: `Deletion failed. Reference: ${requestIdForError}`, updatedAt: new Date() }).where(eq(schoolDeletionRequest.id, requestId))
    console.error('[SERVER ERROR] school deletion failed', { requestId: requestIdForError, error })
    throw new Error(`School deletion did not finish. Retry from Super Admin. Reference: ${requestIdForError}`, {
      cause: error,
    })
  }
}

export async function getSuperAdminOverviewStats() {
  try {
    await checkSuperAdminPermission()

    const { getCachedData } = await import('@/lib/cache')
    return await getCachedData('super-admin:overview-stats', async () => {
      const { transactionLedger, teacherWallet } = await import('@/lib/db/schema')

      const schoolsList = await db.select().from(school).orderBy(desc(school.createdAt))
      const totalUsers = await db.select({ count: sql<number>`count(*)` }).from(user)
      const totalStudents = await db.select({ count: sql<number>`count(*)` }).from(student)
      const totalTeachers = await db.select({ count: sql<number>`count(*)` }).from(teacher)
      const totalParents = await db.select({ count: sql<number>`count(*)` }).from(parent)
      const totalCBTS = await db.select({ count: sql<number>`count(*)` }).from(assessment)

      const transactions = await db.select().from(transactionLedger).orderBy(desc(transactionLedger.createdAt)).limit(100)
      const teacherWallets = await db.select().from(teacherWallet)

      const paidSchools = schoolsList.filter(s => s.paymentStatus === 'PAID')
      const totalSubscriptionRevenue = paidSchools.length * 30000

      const { getQueueStats } = await import('@/lib/queue')
      const { getSystemMetricsSummary } = await import('@/lib/search-analytics')
      const { getOnlineUsersCount } = await import('@/lib/realtime-bus')

      const queueStats = getQueueStats()
      const systemMetrics = getSystemMetricsSummary()
      const onlineUsersCount = getOnlineUsersCount()

      return {
        success: true,
        stats: {
          totalSchools: schoolsList.length,
          paidSchoolsCount: paidSchools.length,
          pendingSchoolsCount: schoolsList.length - paidSchools.length,
          totalSubscriptionRevenue,
          totalUsersCount: Number(totalUsers[0]?.count || 0),
          studentsCount: Number(totalStudents[0]?.count || 0),
          teachersCount: Number(totalTeachers[0]?.count || 0),
          parentsCount: Number(totalParents[0]?.count || 0),
          cbtCount: Number(totalCBTS[0]?.count || 0),
          onlineUsersCount,
          queueStats,
          systemMetrics,
        },
        schools: schoolsList,
        transactions,
        teacherWallets,
      }
    }, 1, ['super_admin:overview'])
  } catch (error: unknown) {
    return sanitizeServerError('getSuperAdminOverviewStats', error, 'Unable to retrieve system statistics.')
  }
}

export async function awardStudentGiftAction(data: {
  studentId: string
  title: string
  reason?: string
  amount: number
  giftType?: 'CASH' | 'FEE_CREDIT' | 'CASH_OR_FEE'
  expirationHours?: number
}) {
  try {
    await checkSuperAdminPermission()

    const studentRecord = await db.query.student.findFirst({
      where: eq(student.id, data.studentId)
    })

    if (!studentRecord) throw new Error('Student record not found.')

    const { studentGifts } = await import('@/lib/db/schema')
    const giftId = `gift_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
    const expiresAt = new Date(Date.now() + (data.expirationHours || 48) * 60 * 60 * 1000)

    await db.insert(studentGifts).values({
      id: giftId,
      schoolId: studentRecord.schoolId,
      studentId: data.studentId,
      title: data.title,
      reason: data.reason || null,
      amount: data.amount.toFixed(2),
      giftType: data.giftType || 'CASH_OR_FEE',
      status: 'AVAILABLE',
      receivedAt: new Date(),
      expiresAt: expiresAt,
      createdAt: new Date()
    })

    revalidatePath('/dashboard/super-admin')
    revalidatePath('/dashboard/student/leaderboard')
    return { success: true, giftId }
  } catch (error: unknown) {
    return sanitizeServerError('awardStudentGiftAction', error, 'Unable to award student gift.')
  }
}

export async function toggleUserSuspensionAction(userId: string, suspend: boolean, reason?: string) {
  try {
    const adminUser = await checkSuperAdminPermission()

    await db.transaction(async (tx) => {
      await tx.update(teacher)
        .set({ isActive: !suspend, status: suspend ? 'SUSPENDED' : 'APPROVED', updatedAt: new Date() })
        .where(eq(teacher.userId, userId))

      await tx.update(student)
        .set({ isActive: !suspend, registrationStatus: suspend ? 'SUSPENDED' : 'ACTIVE', updatedAt: new Date() })
        .where(eq(student.userId, userId))

      await tx.insert(auditLog).values({
        id: randomUUID(),
        userId: adminUser.id,
        action: suspend ? 'USER_SUSPENDED' : 'USER_REACTIVATED',
        resource: 'user',
        resourceId: userId,
        details: { reason: reason?.trim() || null },
        createdAt: new Date(),
      })
    })

    revalidatePath('/dashboard/super-admin')
    return { success: true }
  } catch (error: unknown) {
    return sanitizeServerError('toggleUserSuspensionAction', error, 'Unable to update account suspension status.')
  }
}

export async function recordDisciplinaryAction(data: {
  userId: string
  title: string
  description: string
  actionType: 'WARNING' | 'SUSPENSION' | 'PROBATION' | 'EXPULSION'
}) {
  try {
    const actor = await checkSuperAdminPermission()
    const title = data.title.trim()
    const description = data.description.trim()
    if (!data.userId || !['WARNING', 'SUSPENSION', 'PROBATION', 'EXPULSION'].includes(data.actionType) ||
      !title || title.length > 160 || description.length < 5 || description.length > 4000) {
      throw new Error('Enter a title and description (up to 4,000 characters) for this action.')
    }

    const target = await db.query.user.findFirst({
      where: eq(user.id, data.userId),
      columns: { id: true, schoolId: true },
      with: { userRole: true },
    })
    if (!target) throw new Error('Target account not found.')

    const studentRecord = target.userRole?.role === 'STUDENT' || target.userRole?.role === 'PUPIL'
      ? await db.query.student.findFirst({ where: eq(student.userId, target.id) })
      : null
    await db.transaction(async (tx) => {
      await tx.insert(notification).values({
        id: randomUUID(),
        userId: data.userId,
        title: `DISCIPLINARY NOTICE: ${data.actionType}`,
        message: `${title}: ${description}`,
        type: 'DISCIPLINARY',
        createdAt: new Date()
      })
      if (studentRecord) {
        await tx.execute(sql`
          INSERT INTO public.disciplinary_records (
            id, student_id, reported_by_id, incident_date, incident_type, description, sanction, status, created_at, updated_at
          ) VALUES (
            ${randomUUID()}::uuid, ${studentRecord.id}, ${actor.id}, CURRENT_DATE,
            ${`SUPER_ADMIN ${data.actionType}: ${title}`}, ${description}, ${data.actionType}, 'PENDING', NOW(), NOW()
          )
        `)
      }
    })

    if (data.actionType === 'SUSPENSION' || data.actionType === 'EXPULSION') {
      await toggleUserSuspensionAction(data.userId, true, description)
    }

    revalidatePath('/dashboard/super-admin')
    revalidatePath('/dashboard/admin/disciplinary/cases')
    revalidatePath('/dashboard/super-admin/disciplinary')
    return { success: true }
  } catch (error: unknown) {
    return sanitizeServerError('recordDisciplinaryAction', error, 'Unable to record disciplinary action.')
  }
}

export async function toggleSchoolParentRegistrationAction(schoolId: string, allowParents: boolean) {
  try {
    await checkSuperAdminPermission()

    await db.update(school)
      .set({ allowParents, updatedAt: new Date() })
      .where(eq(school.id, schoolId))

    revalidatePath('/dashboard/super-admin/overview')
    return { success: true }
  } catch (error: unknown) {
    return sanitizeServerError('toggleSchoolParentRegistrationAction', error, 'Unable to update school registration settings.')
  }
}

export async function updateSchoolPaymentStatusAction(schoolId: string, status: 'PAID' | 'PENDING', paymentReference?: string) {
  try {
    await checkSuperAdminPermission()

    const schoolRecord = await db.query.school.findFirst({ where: eq(school.id, schoolId) })
    if (!schoolRecord) throw new Error('School not found.')

    // If marking PAID, require a verified Paystack payment reference — prevents bypass.
    if (status === 'PAID') {
      if (!paymentReference || typeof paymentReference !== 'string' || paymentReference.length > 100) {
        throw new Error('A verified Paystack payment reference is required to mark a school as PAID.')
      }

      // Verify the payment reference exists and is successful in the database.
      const existingSchoolByRef = await db.query.school.findFirst({ where: eq(school.paymentReference, paymentReference) })
      if (!existingSchoolByRef || existingSchoolByRef.id !== schoolId) {
        throw new Error('The payment reference does not match this school.')
      }

      if (schoolRecord.paymentStatus === 'PAID') {
        return { success: true } // Already paid — idempotent
      }

      // Confirm with Paystack server-side before marking PAID.
      const verification = await serviceVerifyPaystackPayment({ reference: paymentReference, expectedAmount: 30161.25 })
      if (!verification.success || verification.status !== 'success') {
        throw new Error('Paystack verification failed. Payment cannot be marked PAID without a successful provider confirmation.')
      }
    }

    await db.update(school)
      .set({ paymentStatus: status, updatedAt: new Date() })
      .where(eq(school.id, schoolId))

    revalidatePath('/dashboard/super-admin/overview')
    return { success: true }
  } catch (error: unknown) {
    return sanitizeServerError('updateSchoolPaymentStatusAction', error, 'Unable to update school payment status.')
  }
}

export async function sendSystemWideNotificationAction(input: {
  title: string
  message: string
  targetSchoolId?: string
  targetRole?: string
}) {
  try {
    await checkSuperAdminPermission()

    let targetUsers: { id: string }[] = []

    if (input.targetSchoolId) {
      targetUsers = await db.select({ id: user.id }).from(user).where(eq(user.schoolId, input.targetSchoolId))
    } else {
      targetUsers = await db.select({ id: user.id }).from(user)
    }

    const notificationInserts: (typeof notification.$inferInsert)[] = targetUsers.map(u => ({
      id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      userId: u.id,
      schoolId: input.targetSchoolId || null,
      title: input.title,
      message: input.message,
      type: 'SYSTEM_BROADCAST',
      createdAt: new Date()
    }))

    if (notificationInserts.length > 0) {
      for (let i = 0; i < notificationInserts.length; i += 500) {
        await db.insert(notification).values(notificationInserts.slice(i, i + 500))
      }
    }

    revalidatePath('/dashboard/super-admin/overview')
    return { success: true, count: notificationInserts.length }
  } catch (error: unknown) {
    return sanitizeServerError('sendSystemWideNotificationAction', error, 'Unable to broadcast system notifications.')
  }
}

export async function getAllUsersForSuperAdmin() {
  try {
    await checkSuperAdminPermission()

    const usersList = await db.query.user.findMany({
      with: {
        school: true,
        userRole: true,
        student: true,
        teacher: true,
        parent: true
      },
      orderBy: (user, { desc }) => [desc(user.createdAt)]
    })

    return { success: true, users: usersList }
  } catch (error: unknown) {
    return sanitizeServerError('getAllUsersForSuperAdmin', error, 'Unable to fetch users list.')
  }
}

export async function updateUserRoleAction(userId: string, newRole: string) {
  try {
    await checkSuperAdminPermission()

    await db.update(userRole)
      .set({ role: newRole })
      .where(eq(userRole.userId, userId))

    revalidatePath('/dashboard/super-admin/overview')
    return { success: true }
  } catch (error: unknown) {
    return sanitizeServerError('updateUserRoleAction', error, 'Unable to update user role.')
  }
}

export async function deleteUserAccountAction(userId: string) {
  try {
    await checkSuperAdminPermission()

    await db.delete(user).where(eq(user.id, userId))
    revalidatePath('/dashboard/super-admin/overview')
    return { success: true }
  } catch (error: unknown) {
    return sanitizeServerError('deleteUserAccountAction', error, 'Unable to delete user account.')
  }
}

export async function getAllCBTsForSuperAdmin() {
  try {
    await checkSuperAdminPermission()

    const cbtsList = await db.query.assessment.findMany({
      where: inArray(assessment.status, ['pending_approval', 'draft']),
      with: {
        school: true,
        subject: true,
        questions: true
      },
      orderBy: (assessment, { desc }) => [desc(assessment.createdAt)]
    })

    return {
      success: true,
      cbts: cbtsList.map((cbt) => ({
        ...cbt,
        subjectName: cbt.subject?.name ?? null,
        targetClass: cbt.targetClassId ?? null,
      })),
    }
  } catch (error: unknown) {
    return sanitizeServerError('getAllCBTsForSuperAdmin', error, 'Unable to retrieve CBT assessments.')
  }
}

export async function getPendingSchoolApplicationsAction() {
  try {
    await checkSuperAdminPermission()

    const applications = await db.select({
      id: schoolRegistrationApplication.id,
      schoolId: schoolRegistrationApplication.schoolId,
      applicantEmail: schoolRegistrationApplication.applicantEmail,
      applicantPhone: schoolRegistrationApplication.applicantPhone,
      applicantName: schoolRegistrationApplication.applicantName,
      schoolName: schoolRegistrationApplication.schoolName,
      schoolCode: school.code,
      schoolAddress: schoolRegistrationApplication.schoolAddress,
      proofOfAddressUrl: schoolRegistrationApplication.proofOfAddressFileUrl,
      documentVerificationStatus: schoolRegistrationApplication.documentVerificationStatus,
      paymentStatus: schoolRegistrationApplication.paymentStatus,
      paymentOtpVerifiedAt: schoolRegistrationApplication.paymentOtpVerifiedAt,
      approvalStatus: schoolRegistrationApplication.approvalStatus,
      rejectionReason: schoolRegistrationApplication.rejectionReason,
      submittedAt: schoolRegistrationApplication.submittedAt,
    })
      .from(schoolRegistrationApplication)
      .leftJoin(school, eq(school.id, schoolRegistrationApplication.schoolId))
      .where(eq(schoolRegistrationApplication.approvalStatus, 'PENDING_REVIEW'))
      .orderBy(desc(schoolRegistrationApplication.submittedAt))

    return { success: true, applications }
  } catch (error: unknown) {
    return sanitizeServerError('getPendingSchoolApplicationsAction', error, 'Unable to fetch school applications queue.')
  }
}

export async function reviewSchoolApplicationAction(input: {
  applicationId: string
  documentStatus?: 'VERIFIED' | 'REJECTED'
  approvalStatus?: 'APPROVED' | 'REJECTED' | 'SUSPENDED'
  rejectionReason?: string
}) {
  try {
    const adminUser = await checkSuperAdminPermission()

    const appRecord = await db.query.schoolRegistrationApplication.findFirst({
      where: eq(schoolRegistrationApplication.id, input.applicationId)
    })

    if (!appRecord) {
      return { success: false, error: 'School application not found.' }
    }

    await db.update(schoolRegistrationApplication)
      .set({
        documentVerificationStatus: input.documentStatus || appRecord.documentVerificationStatus,
        approvalStatus: input.approvalStatus || appRecord.approvalStatus,
        rejectionReason: input.rejectionReason || appRecord.rejectionReason,
        reviewedBy: adminUser.id,
        reviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(schoolRegistrationApplication.id, input.applicationId))

    revalidatePath('/dashboard/super-admin/overview')
    revalidatePath('/dashboard/super-admin/applications')
    return { success: true }
  } catch (error: unknown) {
    return sanitizeServerError('reviewSchoolApplicationAction', error, 'Failed to update application review state.')
  }
}

export async function activateSchoolAdminAction(applicationId: string) {
  try {
    const adminUser = await checkSuperAdminPermission()

    const appRecord = await db.query.schoolRegistrationApplication.findFirst({
      where: eq(schoolRegistrationApplication.id, applicationId)
    })

    if (!appRecord) {
      return { success: false, error: 'School application not found.' }
    }

    // Recommended approval rule enforcement
    if (appRecord.paymentStatus !== 'SUCCESS') {
      return { success: false, error: 'Cannot activate school until its payment is confirmed.' }
    }
    if (!appRecord.paymentOtpVerifiedAt) {
      return { success: false, error: 'Cannot activate school until the registration email OTP is verified.' }
    }
    if (appRecord.documentVerificationStatus !== 'VERIFIED') {
      return { success: false, error: 'Cannot activate school: Proof of address document must be VERIFIED.' }
    }
    if (appRecord.approvalStatus !== 'APPROVED') {
      return { success: false, error: 'Cannot activate school: Approval status must be APPROVED.' }
    }

    const applicantEmail = appRecord.applicantEmail.trim().toLowerCase()
    let finalUserId: string = randomUUID()
    let temporaryPassword: string | undefined

    // 1. Create or locate Supabase Auth user (handling existing user safely)
    const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
    if (!secretKey) throw new Error('School administrator account provisioning is unavailable because Supabase authentication is not configured.')
    const { createClient: createSupabaseAdminClient } = await import('@supabase/supabase-js')
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://dummy.supabase.co'
    const supabaseAdmin = createSupabaseAdminClient(supabaseUrl, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    // Check existing user by email
    const { data: existingList, error: listError } = await supabaseAdmin.auth.admin.listUsers()
    if (listError) throw new Error(`Could not check existing school administrator account: ${listError.message}`)
    const existingAuthUser = existingList?.users?.find(u => u.email?.toLowerCase() === applicantEmail)

    if (existingAuthUser) {
      finalUserId = existingAuthUser.id
    } else {
      temporaryPassword = generateTemporaryPassword()
      const createRes = await supabaseAdmin.auth.admin.createUser({
        id: finalUserId,
        email: applicantEmail,
        password: temporaryPassword,
        email_confirm: true,
        user_metadata: {
          full_name: appRecord.applicantName,
          role: 'SCHOOL_ADMIN',
          school_id: appRecord.schoolId,
          must_change_password: true,
        },
        app_metadata: { must_change_password: true },
      })
      if (createRes.error || !createRes.data?.user?.id) {
        throw new Error(`School administrator account could not be created: ${createRes.error?.message || 'Unknown error'}`)
      }
      finalUserId = createRes.data.user.id
    }

    await db.transaction(async (tx) => {
      // 2. Create or ensure application user record exists
      await tx.insert(user).values({
        id: finalUserId,
        email: applicantEmail,
        name: appRecord.applicantName,
        schoolId: appRecord.schoolId,
        adminLevel: appRecord.adminLevel || 'PRIMARY_ADMIN',
        mustChangePassword: Boolean(temporaryPassword),
        lastIdentityId: appRecord.schoolId,
        lastIdentityAt: new Date(),
      }).onConflictDoNothing()

      // 3. Create global user_role record
      await tx.insert(userRole).values({
        id: randomUUID(),
        userId: finalUserId,
        role: 'SCHOOL_ADMIN',
      }).onConflictDoNothing()

      // 4. Create active school_admin_roles record
      if (appRecord.schoolId) {
        await tx.insert(schoolAdminRoles).values({
          id: randomUUID(),
          schoolId: appRecord.schoolId,
          userId: finalUserId,
          level: appRecord.adminLevel || 'PRIMARY_ADMIN',
          isActive: true,
          approvedBy: adminUser.id,
          approvedAt: new Date(),
        }).onConflictDoUpdate({
          target: [schoolAdminRoles.schoolId, schoolAdminRoles.userId],
          set: {
            isActive: true,
            approvedBy: adminUser.id,
            approvedAt: new Date(),
          }
        })

        // Activate school record
        await tx.update(school)
          .set({ paymentStatus: 'PAID', updatedAt: new Date() })
          .where(eq(school.id, appRecord.schoolId))
      }

      // 5. Record approval in audit_log
      await tx.insert(auditLog).values({
        id: randomUUID(),
        userId: adminUser.id,
        action: 'APPROVE_SCHOOL_ADMIN',
        resource: 'school_registration_application',
        resourceId: applicationId,
        details: {
          applicantEmail,
          schoolId: appRecord.schoolId,
          activatedAdminUserId: finalUserId,
        },
        createdAt: new Date(),
      })
    })

    revalidatePath('/dashboard/super-admin/overview')
    revalidatePath('/dashboard/super-admin/applications')
    const emailResult = await sendSchoolApprovalEmailOnce(applicationId, temporaryPassword)
    return {
      success: true,
      activatedUserId: finalUserId,
      approvalEmailSent: emailResult.sent || emailResult.alreadySent,
    }
  } catch (error: unknown) {
    return sanitizeServerError('activateSchoolAdminAction', error, 'School admin activation failed.')
  }
}

export async function getSuperAdminSupportTicketsAction() {
  try {
    await checkSuperAdminPermission()

    const { supportTicketReply } = await import('@/lib/db/schema')
    const tickets = await db.query.supportTicket.findMany({
      orderBy: (ticket, { desc }) => [desc(ticket.createdAt)],
    })

    const result: Array<(typeof tickets)[number] & {
      schoolName: string | null
      userName: string
      userEmail: string
      replies: (typeof supportTicketReply.$inferSelect)[]
    }> = []
    for (const t of tickets) {
      const userRec = t.userId
        ? await db.query.user.findFirst({ where: eq(user.id, t.userId) })
        : null
      const replies = await db.select().from(supportTicketReply).where(eq(supportTicketReply.ticketId, t.id)).orderBy(desc(supportTicketReply.createdAt))

      result.push({
        ...t,
        schoolName: t.schoolId ? (await db.query.school.findFirst({ where: eq(school.id, t.schoolId), columns: { name: true } }))?.name || null : null,
        userName: userRec?.name || t.contactName || 'Portal User',
        userEmail: userRec?.email || t.contactEmail || 'N/A',
        replies,
      })
    }

    return { success: true, tickets: result }
  } catch (error: unknown) {
    return sanitizeServerError('getSuperAdminSupportTicketsAction', error, 'Unable to retrieve support tickets.')
  }
}

export async function approveSupportTicketAction(ticketId: string) {
  try {
    const adminUser = await checkSuperAdminPermission()
    const { supportTicket } = await import('@/lib/db/schema')
    const ticket = await db.query.supportTicket.findFirst({ where: eq(supportTicket.id, ticketId) })
    if (!ticket) return { success: false, error: 'Support ticket not found.' }
    if (ticket.approvedAt) return { success: true }
    await db.update(supportTicket).set({ approvedAt: new Date(), approvedBy: adminUser.id, updatedAt: new Date() })
      .where(eq(supportTicket.id, ticketId))
    if (ticket.userId) {
      const { sendPushNotification } = await import('@/lib/services/notifications')
      await sendPushNotification({ userId: ticket.userId, title: `Support request approved: ${ticket.ticketNumber}`, body: 'A Super Admin has reviewed your support request and it is now being handled.', type: 'SUPPORT_APPROVED', data: { ticketId, ticketNumber: ticket.ticketNumber, supportType: ticket.supportType }, link: '/dashboard', eventKey: `support-approved:${ticket.id}` })
    }
    revalidatePath('/dashboard/super-admin/support')
    return { success: true }
  } catch (error: unknown) {
    return sanitizeServerError('approveSupportTicketAction', error, 'Failed to approve support ticket.')
  }
}

export async function replyToSupportTicketAction(ticketId: string, message: string) {
  try {
    const adminUser = await checkSuperAdminPermission()
    const trimmedMessage = message.trim()
    if (!trimmedMessage || trimmedMessage.length > 5000) {
      return { success: false, error: 'Reply must be between 1 and 5,000 characters.' }
    }

    const { supportTicket, supportTicketReply } = await import('@/lib/db/schema')
    const ticket = await db.query.supportTicket.findFirst({
      where: eq(supportTicket.id, ticketId),
    })

    if (!ticket) {
      return { success: false, error: 'Support ticket not found.' }
    }
    if (!ticket.approvedAt) return { success: false, error: 'Approve this support request before replying.' }

    const replyId = randomUUID()
    await db.insert(supportTicketReply).values({
      id: replyId,
      ticketId,
      senderId: adminUser.id,
      message: trimmedMessage,
      createdAt: new Date(),
    })

    await db.update(supportTicket)
      .set({
        status: 'IN_PROGRESS',
        updatedAt: new Date(),
      })
      .where(eq(supportTicket.id, ticketId))

    if (ticket.userId) {
      const { sendPushNotification } = await import('@/lib/services/notifications')
      await sendPushNotification({
        userId: ticket.userId,
        title: `Support response: ${ticket.ticketNumber}`,
        body: trimmedMessage,
        type: 'SUPPORT_REPLY',
        data: { ticketId, ticketNumber: ticket.ticketNumber },
        link: '/dashboard',
        eventKey: `support-reply:${replyId}`,
      })
    }

    revalidatePath('/dashboard/super-admin/overview')
    return { success: true, replyId }
  } catch (error: unknown) {
    return sanitizeServerError('replyToSupportTicketAction', error, 'Failed to send response to support ticket.')
  }
}

export async function closeSupportTicketAction(ticketId: string, resolution: string) {
  try {
    const adminUser = await checkSuperAdminPermission()
    const text = resolution.trim()
    if (!text || text.length > 5000) return { success: false, error: 'Resolution must be between 1 and 5,000 characters.' }
    const { supportTicket } = await import('@/lib/db/schema')
    const ticket = await db.query.supportTicket.findFirst({ where: eq(supportTicket.id, ticketId) })
    if (!ticket) return { success: false, error: 'Support ticket not found.' }
    if (!ticket.approvedAt) return { success: false, error: 'Approve this ticket before closing it.' }
    if (ticket.status === 'RESOLVED') return { success: false, error: 'This support ticket is already closed.' }
    await db.update(supportTicket).set({ status: 'RESOLVED', resolution: text, resolvedAt: new Date(), updatedAt: new Date() }).where(eq(supportTicket.id, ticketId))
    if (ticket.userId) {
      const { sendPushNotification } = await import('@/lib/services/notifications')
      await sendPushNotification({
        userId: ticket.userId,
        title: `Support ticket resolved: ${ticket.ticketNumber}`,
        body: text,
        type: 'SUPPORT_RESOLVED',
        data: { ticketId, ticketNumber: ticket.ticketNumber, resolvedBy: adminUser.id },
        link: '/dashboard',
        eventKey: `support-resolved:${ticket.id}:${Date.now()}`,
      })
    }
    revalidatePath('/dashboard/super-admin/support')
    return { success: true }
  } catch (error: unknown) {
    return sanitizeServerError('closeSupportTicketAction', error, 'Failed to close support ticket.')
  }
}

export async function quickReplySupportTicketAction(ticketId: string) {
  const quickMessage = "We have taken note of the support submitted, we'll get back to you shortly"
  return replyToSupportTicketAction(ticketId, quickMessage)
}

export async function approveCBTAssessmentAction(assessmentId: string, approved: boolean, comment?: string) {
  try {
    await checkSuperAdminPermission()
    await handleCBTDecision(assessmentId, approved ? 'approve' : 'reject', comment || '')
    revalidatePath('/dashboard/super-admin/cbts')
    revalidatePath('/dashboard/super-admin/overview')
    return { success: true }
  } catch (error: unknown) {
    return sanitizeServerError('approveCBTAssessmentAction', error, 'Unable to update assessment status.')
  }
}

// ===== SCHOOL REGISTRATION APPLICATIONS QUEUE & APPROVALS =====

export async function getSchoolApplicationsForSuperAdmin() {
  const requestId = randomUUID()
  try {
    await checkSuperAdminPermission()

    const applications = await db.select().from(schoolRegistrationApplication).orderBy(desc(schoolRegistrationApplication.submittedAt))

    return { success: true, applications }
  } catch (error: unknown) {
    console.error('Failed to fetch school applications for Super Admin:', { requestId, error: error instanceof Error ? error.message : error })
    return { success: false, error: 'Unable to retrieve school applications. Please try again.', requestId }
  }
}

export async function verifyApplicationDocumentAction(input: {
  applicationId: string
  status: 'VERIFIED' | 'REJECTED'
  rejectionReason?: string
}) {
  const requestId = randomUUID()
  try {
    const superAdminUser = await checkSuperAdminPermission()

    await db.update(schoolRegistrationApplication).set({
      documentVerificationStatus: input.status,
      rejectionReason: input.status === 'REJECTED' ? (input.rejectionReason || 'Proof of address document rejected.') : null,
      reviewedBy: superAdminUser.id,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(schoolRegistrationApplication.id, input.applicationId))

    revalidatePath('/dashboard/super-admin/overview')
    revalidatePath('/dashboard/super-admin/applications')
    return { success: true }
  } catch (error: unknown) {
    console.error('Failed to verify application document:', { requestId, error: error instanceof Error ? error.message : error })
    return { success: false, error: 'Unable to update document verification status.', requestId }
  }
}

export async function approveSchoolApplicationAction(input: {
  applicationId: string
  adminLevel?: string
}) {
  const requestId = randomUUID()
  try {
    const superAdminUser = await checkSuperAdminPermission()

    const appRecord = await db.query.schoolRegistrationApplication.findFirst({
      where: eq(schoolRegistrationApplication.id, input.applicationId)
    })

    if (!appRecord) {
      return { success: false, error: 'School application record not found.' }
    }

    if (appRecord.paymentStatus !== 'SUCCESS') {
      return { success: false, error: 'Cannot approve application until its payment is confirmed.' }
    }
    if (!appRecord.paymentOtpVerifiedAt) {
      return { success: false, error: 'Cannot approve application until the registration email OTP is verified.' }
    }

    if (appRecord.documentVerificationStatus !== 'VERIFIED') {
      return { success: false, error: 'Cannot approve application until proof of address document is VERIFIED.' }
    }

    const email = appRecord.applicantEmail.trim().toLowerCase()
    const targetAdminLevel = input.adminLevel || appRecord.adminLevel || 'PRIMARY_ADMIN'

    // Prevent existing account takeover: check if email belongs to existing user record
    const existingUser = await db.query.user.findFirst({
      where: eq(user.email, email)
    })

    let targetUserId = existingUser?.id
    let temporaryPassword: string | undefined

    if (!existingUser) {
      // New user account creation
      targetUserId = randomUUID()
      const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
      if (!secretKey) throw new Error('School administrator account provisioning is unavailable because Supabase authentication is not configured.')
      const { createClient: createSupabaseAdminClient } = await import('@supabase/supabase-js')
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://dummy.supabase.co'
      const adminClient = createSupabaseAdminClient(supabaseUrl, secretKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })

      temporaryPassword = generateTemporaryPassword()
      const createRes = await adminClient.auth.admin.createUser({
        id: targetUserId,
        email,
        password: temporaryPassword,
        email_confirm: true,
        user_metadata: {
          full_name: appRecord.applicantName,
          role: 'SCHOOL_ADMIN',
          school_id: appRecord.schoolId,
          must_change_password: true,
        },
        app_metadata: { must_change_password: true },
      })

      if (createRes.error || !createRes.data?.user?.id) {
        throw new Error(`School administrator account could not be created: ${createRes.error?.message || 'Unknown error'}`)
      }
      targetUserId = createRes.data.user.id

      await db.insert(user).values({
        id: targetUserId,
        email: email,
        name: appRecord.applicantName,
        schoolId: appRecord.schoolId,
        adminLevel: targetAdminLevel,
        mustChangePassword: true,
        lastIdentityId: appRecord.schoolId,
        lastIdentityAt: new Date(),
      }).onConflictDoNothing()
    }

    if (!targetUserId) {
      targetUserId = randomUUID()
    }

    // Attach SCHOOL_ADMIN identity
    const existingRole = await db.query.userRole.findFirst({ where: eq(userRole.userId, targetUserId!) })
    if (existingRole) {
      await db.update(userRole).set({ role: 'SCHOOL_ADMIN' }).where(eq(userRole.userId, targetUserId!))
      await db.update(user).set({
        schoolId: appRecord.schoolId,
        adminLevel: targetAdminLevel,
        mustChangePassword: false,
        updatedAt: new Date(),
      }).where(eq(user.id, targetUserId!))
    } else {
      await db.insert(userRole).values({
        id: randomUUID(),
        userId: targetUserId!,
        role: 'SCHOOL_ADMIN',
      }).onConflictDoNothing()
    }

    if (appRecord.schoolId) {
      await db.insert(schoolAdminRoles).values({
        id: randomUUID(),
        schoolId: appRecord.schoolId,
        userId: targetUserId!,
        level: targetAdminLevel,
        isActive: true,
      }).onConflictDoNothing()
    }

    // Record approval in audit log
    await db.insert(auditLog).values({
      id: randomUUID(),
      userId: superAdminUser.id,
      action: 'APPROVE_SCHOOL_APPLICATION',
      resource: 'SCHOOL_REGISTRATION_APPLICATION',
      resourceId: input.applicationId,
      details: {
        schoolId: appRecord.schoolId,
        applicantEmail: email,
        adminLevel: targetAdminLevel,
      },
      createdAt: new Date(),
    })

    // Update Application and School records
    await db.update(schoolRegistrationApplication).set({
      approvalStatus: 'APPROVED',
      reviewedBy: superAdminUser.id,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(schoolRegistrationApplication.id, input.applicationId))

    if (appRecord.schoolId) {
      await db.update(school).set({
        paymentStatus: 'PAID',
        updatedAt: new Date(),
      }).where(eq(school.id, appRecord.schoolId))
    }

    revalidatePath('/dashboard/super-admin/overview')
    revalidatePath('/dashboard/super-admin/applications')
    const emailResult = await sendSchoolApprovalEmailOnce(input.applicationId, temporaryPassword)
    return {
      success: true,
      schoolId: appRecord.schoolId,
      adminEmail: email,
      approvalEmailSent: emailResult.sent || emailResult.alreadySent,
    }
  } catch (error: unknown) {
    console.error('Failed to approve school application:', { requestId, error: error instanceof Error ? error.message : error })
    return { success: false, error: 'Unable to approve school application. Please try again.', requestId }
  }
}

export async function rejectSchoolApplicationAction(input: {
  applicationId: string
  rejectionReason: string
}) {
  const requestId = randomUUID()
  try {
    const superAdminUser = await checkSuperAdminPermission()

    await db.update(schoolRegistrationApplication).set({
      approvalStatus: 'REJECTED',
      rejectionReason: input.rejectionReason,
      reviewedBy: superAdminUser.id,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(schoolRegistrationApplication.id, input.applicationId))

    revalidatePath('/dashboard/super-admin/overview')
    revalidatePath('/dashboard/super-admin/applications')
    return { success: true }
  } catch (error: unknown) {
    console.error('Failed to reject school application:', { requestId, error: error instanceof Error ? error.message : error })
    return { success: false, error: 'Unable to reject school application. Please try again.', requestId }
  }
}
