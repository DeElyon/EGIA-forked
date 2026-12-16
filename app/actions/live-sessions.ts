'use server'

import { randomUUID } from 'crypto'
import { and, desc, eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { adultEducationClass, liveSessionMessage, parent, school, student, teacher, user as userTable } from '@/lib/db/schema'
import { rateLimit } from '@/lib/rate-limit'
import { isTeacherAppointedForAdultEd, checkWeeklyPaymentStatus } from '@/app/actions/adult-education'
import { canSchoolAdminAccess } from '@/lib/auth/school-admin-permissions'
import { isSuperAdminEmail, isSuperAdminUser } from '@/lib/auth/super-admin'

async function getAccessibleSession(sessionId: string) {
  const authSession = await auth.getSession()
  const actor = authSession?.user
  if (!actor) throw new Error('Sign in to join this live session.')
  const liveClass = await db.query.adultEducationClass.findFirst({ where: eq(adultEducationClass.id, sessionId) })
  if (!liveClass?.schoolId) throw new Error('Live session not found.')
  if (liveClass.streamStatus !== 'LIVE') throw new Error(liveClass.streamStatus === 'ENDED' ? 'This live session has ended.' : 'This session has not started yet.')

  const role = actor.role.toUpperCase()
  if (role === 'SUPER_ADMIN') {
    if (!await isSuperAdminUser(actor.id) && !await isSuperAdminEmail(actor.email)) throw new Error('Super Admin access could not be verified.')
    return { actor, liveClass, role }
  }
  const userRecord = await db.query.user.findFirst({ where: eq(userTable.id, actor.id), columns: { schoolId: true } })

  if (role === 'TEACHER') {
    if (!await isTeacherAppointedForAdultEd()) throw new Error('Only the appointed Adult Education teacher can join this session.')
    const profile = await db.query.teacher.findFirst({ where: eq(teacher.userId, actor.id) })
    if (!profile || profile.schoolId !== liveClass.schoolId) throw new Error('Teacher assignment could not be verified.')
  } else if (role === 'PARENT') {
    if (liveClass.type !== 'LIVE') throw new Error('This session is not available to Adult Education learners.')
    const profile = await db.query.parent.findFirst({ where: eq(parent.userId, actor.id) })
    const payment = await checkWeeklyPaymentStatus()
    if (!profile || profile.schoolId !== liveClass.schoolId || !payment.isPaid || payment.enrollment?.schoolId !== liveClass.schoolId) {
      throw new Error('An active, paid Adult Education enrollment is required to join.')
    }
  } else if (role === 'STUDENT' || role === 'PUPIL') {
    if (liveClass.type !== 'WEEKEND_LIVE') throw new Error('This session is not available to students.')
    const profile = await db.query.student.findFirst({ where: eq(student.userId, actor.id) })
    if (!profile || profile.schoolId !== liveClass.schoolId || !profile.isActive || !profile.registrationPaid || profile.registrationStatus !== 'ACTIVE') {
      throw new Error('An active student registration is required to join.')
    }
    const registrationDueAt = profile.registrationDueDate || new Date(profile.createdAt.getTime() + 120 * 24 * 60 * 60 * 1000)
    if (registrationDueAt.getTime() <= Date.now()) throw new Error('Renew student registration before joining live classes.')
  } else if (role === 'ADMIN' || role === 'SCHOOL_ADMIN') {
    if (liveClass.type === 'WEEKEND_LIVE') throw new Error('This session is for students and pupils.')
    if (!userRecord?.schoolId || userRecord.schoolId !== liveClass.schoolId) throw new Error('This live session is outside your school.')
  } else {
    throw new Error('Your role cannot join this live session.')
  }

  const schoolRecord = await db.query.school.findFirst({ where: eq(school.id, liveClass.schoolId) })
  if (!schoolRecord || schoolRecord.paymentStatus.toUpperCase() !== 'PAID') throw new Error('The school account is not current.')
  const dueAt = schoolRecord.registrationDueDate || new Date((schoolRecord.registrationPaidAt || schoolRecord.createdAt).getTime() + 60 * 24 * 60 * 60 * 1000)
  if (dueAt.getTime() <= Date.now()) throw new Error('The school subscription is overdue.')
  return { actor, liveClass, role }
}

export async function getLiveSessionMessages(sessionId: string) {
  await getAccessibleSession(sessionId)
  const messages = await db.query.liveSessionMessage.findMany({
    where: eq(liveSessionMessage.liveSessionId, sessionId),
    orderBy: [desc(liveSessionMessage.createdAt)],
    limit: 100,
  })
  return messages.reverse()
}

/** Returns the authenticated participant identity only after the session access checks pass. */
export async function getLiveStreamIdentity(sessionId: string) {
  const { actor, role } = await getAccessibleSession(sessionId)
  return { userId: actor.id, name: actor.name || 'Learner', role }
}

export async function postLiveSessionMessage(sessionId: string, rawContent: string) {
  const { actor, role } = await getAccessibleSession(sessionId)
  const content = typeof rawContent === 'string' ? rawContent.trim().slice(0, 500) : ''
  if (!content) throw new Error('Write a message before sending.')
  const limited = rateLimit(`live-chat:${actor.id}:${sessionId}`, 12, 60)
  if (!limited.allowed) throw new Error('Please wait before sending another message.')
  const name = actor.name?.trim().slice(0, 120) || 'Learner'
  const [message] = await db.insert(liveSessionMessage).values({
    id: randomUUID(), liveSessionId: sessionId, userId: actor.id, userName: name,
    userRole: role, content, createdAt: new Date(),
  }).returning()
  revalidatePath(`/dashboard/student/weekend-live`)
  return message
}

export async function setLiveSessionStatus(sessionId: string, status: 'LIVE' | 'ENDED') {
  const authSession = await auth.getSession()
  const actor = authSession?.user
  if (!actor) throw new Error('Sign in to manage a live session.')
  const liveClass = await db.query.adultEducationClass.findFirst({ where: eq(adultEducationClass.id, sessionId) })
  if (!liveClass?.schoolId) throw new Error('Live session not found.')
  const role = actor.role.toUpperCase()
  if (!['ADMIN', 'SCHOOL_ADMIN', 'SUPER_ADMIN', 'TEACHER'].includes(role)) throw new Error('Your role cannot manage live sessions.')
  if (role === 'SUPER_ADMIN') {
    if (!await isSuperAdminUser(actor.id) && !await isSuperAdminEmail(actor.email)) throw new Error('Super Admin access could not be verified.')
    // Platform administrators can moderate every school session.
  } else if (role === 'TEACHER') {
    const profile = await db.query.teacher.findFirst({ where: eq(teacher.userId, actor.id) })
    if (!profile || profile.schoolId !== liveClass.schoolId || !await isTeacherAppointedForAdultEd()) throw new Error('Only the appointed teacher can manage this school live session.')
  } else {
    if (role === 'SCHOOL_ADMIN' && !canSchoolAdminAccess(actor.adminLevel, 'publish', 'school_settings')) {
      throw new Error('Your school administrator role cannot manage live sessions.')
    }
    const actorSchoolId = actor.schoolId || (await db.query.user.findFirst({ where: eq(userTable.id, actor.id), columns: { schoolId: true } }))?.schoolId
    if (actorSchoolId !== liveClass.schoolId) throw new Error('This session is outside your school.')
  }
  const schoolRecord = await db.query.school.findFirst({ where: eq(school.id, liveClass.schoolId) })
  if (!schoolRecord || schoolRecord.paymentStatus.toUpperCase() !== 'PAID') throw new Error('School subscription must be current to broadcast.')
  const schoolDueAt = schoolRecord.registrationDueDate || new Date((schoolRecord.registrationPaidAt || schoolRecord.createdAt).getTime() + 60 * 24 * 60 * 60 * 1000)
  if (schoolDueAt.getTime() <= Date.now()) throw new Error('The school subscription is overdue.')
  if (status === 'LIVE' && liveClass.scheduledAt && liveClass.scheduledAt.getTime() > Date.now() + 15 * 60 * 1000) {
    throw new Error('This class is scheduled for later. You can start it 15 minutes before the scheduled time.')
  }
  if (liveClass.streamStatus === 'ENDED') throw new Error('An ended stream cannot be restarted. Schedule a new session.')
  await db.update(adultEducationClass).set({ streamStatus: status }).where(and(eq(adultEducationClass.id, sessionId), eq(adultEducationClass.schoolId, liveClass.schoolId)))
  revalidatePath('/dashboard/teacher/adult-education/live-classes')
  revalidatePath('/dashboard/student/weekend-live')
  return { success: true }
}
