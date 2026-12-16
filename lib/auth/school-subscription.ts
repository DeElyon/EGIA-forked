import 'server-only'

import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db'
import { school, schoolAdminRoles, schoolDeletionRequest, user as userTable } from '@/lib/db/schema'

const SCHOOL_RENEWAL_PERIOD_MS = 60 * 24 * 60 * 60 * 1000

export async function getSchoolSubscriptionState(userId: string) {
  const [userRecord, adminRole] = await Promise.all([
    db.query.user.findFirst({ where: eq(userTable.id, userId), columns: { schoolId: true } }),
    db.query.schoolAdminRoles.findFirst({
      where: and(eq(schoolAdminRoles.userId, userId), eq(schoolAdminRoles.isActive, true)),
      columns: { schoolId: true },
    }),
  ])
  if (userRecord?.schoolId && adminRole?.schoolId && userRecord.schoolId !== adminRole.schoolId) {
    throw new Error('Your school assignment could not be verified.')
  }
  const schoolId = adminRole?.schoolId || userRecord?.schoolId
  if (!schoolId) return null
  const schoolRecord = await db.query.school.findFirst({ where: eq(school.id, schoolId) })
  if (!schoolRecord) throw new Error('Your assigned school could not be found.')
  const deletionRequest = await db.query.schoolDeletionRequest.findFirst({
    where: and(eq(schoolDeletionRequest.schoolId, schoolRecord.id), inArray(schoolDeletionRequest.status, ['PENDING', 'PROCESSING', 'FAILED'])),
    columns: { id: true, status: true },
  })

  const paidAt = schoolRecord.registrationPaidAt || schoolRecord.createdAt
  const dueAt = schoolRecord.registrationDueDate || new Date(paidAt.getTime() + SCHOOL_RENEWAL_PERIOD_MS)
  const now = new Date()
  const paymentStatus = schoolRecord.paymentStatus.toUpperCase()
  return {
    schoolId: schoolRecord.id,
    schoolName: schoolRecord.name,
    adminEmail: schoolRecord.adminEmail,
    paymentStatus,
    dueAt,
    daysRemaining: Math.ceil((dueAt.getTime() - now.getTime()) / 86_400_000),
    locked: Boolean(deletionRequest) || paymentStatus !== 'PAID' || dueAt.getTime() <= now.getTime(),
    lockedForRenewal: paymentStatus === 'PAID' && dueAt.getTime() <= now.getTime(),
    lockedForDeletion: Boolean(deletionRequest),
    deletionRequestStatus: deletionRequest?.status || null,
  }
}
