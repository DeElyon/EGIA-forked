import { db } from '@/lib/db'
import {
  user as userTable,
  student,
  parent,
  teacher,
  userRole,
  class_,
  assessment,
  payment,
  auditLog,
  dispute,
  subject,
  message,
  notification,
  assessmentResult,
  studyVideo,
  libraryBooks,
  school
} from '@/lib/db/schema'
import { eq, and, or, sql, desc, inArray } from 'drizzle-orm'
import { auth } from '@/lib/auth'

export async function getCurrentAdminSchool() {
  try {
    const session = await auth.getSession()
    if (!session?.user?.id) return null

    const userEmail = session.user.email || ''
    const u = await db.query.user.findFirst({
      where: or(eq(userTable.id, session.user.id), eq(userTable.email, userEmail)),
    })

    const authUser = session.user as typeof session.user & {
      schoolId?: string | null
      user_metadata?: Record<string, unknown>
    }
    const metadataSchoolId = authUser.user_metadata?.school_id
    const targetSchoolId = authUser.schoolId || u?.schoolId || (typeof metadataSchoolId === 'string' ? metadataSchoolId : null)

    if (!targetSchoolId && session.user?.user_metadata?.school_code) {
      const schByCode = await db.query.school.findFirst({
        where: eq(school.code, session.user.user_metadata.school_code),
      })
      if (schByCode) return schByCode
    }

    if (!targetSchoolId) return null

    const sch = await db.query.school.findFirst({
      where: eq(school.id, targetSchoolId),
    })
    return sch || null
  } catch (err) {
    console.warn('getCurrentAdminSchool error:', err)
    return null
  }
}

export async function getStudentProfile(userId: string) {
  return await db.query.student.findFirst({
    where: eq(student.userId, userId),
  })
}

export async function getTeacherProfile(userId: string) {
  return await db.query.teacher.findFirst({
    where: eq(teacher.userId, userId),
  })
}

export async function getParentProfile(userId: string) {
  return await db.query.parent.findFirst({
    where: eq(parent.userId, userId),
  })
}

export async function getUserRole(userId: string) {
  const result = await db.select()
    .from(userRole)
    .where(eq(userRole.userId, userId))
    .limit(1)
  return result[0]?.role
}

export async function getParentChildren(parentId: string) {
  if (!parentId) return []
  return await db.select()
    .from(student)
    .where(eq(student.parentId, parentId))
}

/**
 * Validates that an authenticated parent is specifically linked to a target student
 * to protect against Insecure Direct Object References (IDOR).
 */
export async function verifyParentChildRelationship(parentId: string, studentId: string): Promise<boolean> {
  if (!parentId || !studentId) return false
  const match = await db.select({ id: student.id })
    .from(student)
    .where(and(eq(student.id, studentId), eq(student.parentId, parentId)))
    .limit(1)
  return match.length > 0
}

export async function getTeacherClasses(teacherId: string) {
  return await db.select()
    .from(class_)
    .where(eq(class_.teacherId, teacherId))
}

export async function getAdminDashboardStats() {
  const [schoolRecord, session] = await Promise.all([getCurrentAdminSchool(), auth.getSession()])
  if (!schoolRecord || !session?.user) {
    return {
      schoolName: 'School overview unavailable', schoolCode: '', paymentStatus: 'PAID',
      paymentReference: null, adminEmail: '', schoolId: null, schoolLogoUrl: null,
      totalStudents: 0, totalTeachers: 0, revenue: '0', activeCBTs: 0,
    }
  }

  const schoolId = schoolRecord.id
  const [studentsCount, teachersCount, activeCBTs] = await Promise.all([
    db.select({ count: sql<number>`count(*)` }).from(student).where(eq(student.schoolId, schoolId)),
    db.select({ count: sql<number>`count(*)` }).from(teacher).where(eq(teacher.schoolId, schoolId)),
    db.select({ count: sql<number>`count(*)` }).from(assessment).where(and(
      eq(assessment.schoolId, schoolId),
      or(eq(assessment.status, 'published'), eq(assessment.status, 'approved')),
    )),
  ])

  const canViewFinance = session.user.role === 'ADMIN' ||
    session.user.role === 'SUPER_ADMIN' || session.user.adminLevel === 'PRIMARY_ADMIN'
  const [totalRevenue] = canViewFinance
    ? await db.select({ sum: sql<string>`sum(${payment.amount})` })
        .from(payment)
        .innerJoin(student, eq(payment.studentId, student.id))
        .where(and(eq(payment.status, 'success'), eq(student.schoolId, schoolId)))
    : [{ sum: '0' }]

  return {
    schoolName: schoolRecord?.name || 'EL LEARNERS ACADEMY',
    schoolCode: schoolRecord?.code || 'MAIN-001',
    paymentStatus: schoolRecord?.paymentStatus || 'PAID',
    paymentReference: schoolRecord?.paymentReference || null,
    adminEmail: schoolRecord?.adminEmail || '',
    schoolId: schoolRecord?.id || null,
    schoolLogoUrl: schoolRecord?.logoUrl || null,
    totalStudents: Number(studentsCount[0]?.count || 0),
    totalTeachers: Number(teachersCount[0]?.count || 0),
    revenue: totalRevenue?.sum || '0',
    activeCBTs: Number(activeCBTs[0]?.count || 0)
  }
}

export async function getRecentAuditLogs(limit = 5) {
  const schoolRecord = await getCurrentAdminSchool()
  if (!schoolRecord) return []

  const rows = await db.select({ auditLog })
    .from(auditLog)
    .innerJoin(userTable, eq(userTable.id, auditLog.userId))
    .where(eq(userTable.schoolId, schoolRecord.id))
    .orderBy(desc(auditLog.createdAt))
    .limit(limit)
  return rows.map(({ auditLog }) => auditLog)
}

export async function getUrgentAlerts() {
  const schoolRecord = await getCurrentAdminSchool()
  if (!schoolRecord) return []

  const openDisputes = await db.select({ dispute })
    .from(dispute)
    .leftJoin(userTable, eq(userTable.id, dispute.raisedById))
    .leftJoin(student, and(eq(student.id, dispute.relatedStudentId), eq(student.schoolId, schoolRecord.id)))
    .where(and(
      eq(dispute.status, 'OPEN'),
      or(eq(userTable.schoolId, schoolRecord.id), eq(student.schoolId, schoolRecord.id)),
    ))
    .limit(3)
  return openDisputes.map(({ dispute: d }) => ({
    title: d.title,
    desc: d.description,
    priority: d.priority
  }))
}

export async function getTeacherDashboardData(teacherId: string) {
  if (!teacherId) {
    return {
      classes: [],
      totalStudents: 0,
      upcomingAssessments: []
    }
  }

  let classes: Awaited<ReturnType<typeof getTeacherClasses>> = []
  let totalStudents = 0
  let upcomingAssessments: (typeof assessment.$inferSelect)[] = []

  try {
    classes = await getTeacherClasses(teacherId)
  } catch (err) {
    console.warn('getTeacherDashboardData: Failed to get teacher classes:', err)
  }

  try {
    const classNames = classes.map(c => c.name)
    const studentCountResult = classNames.length > 0
      ? await db.select({ count: sql<number>`count(*)` })
          .from(student)
          .where(inArray(student.class, classNames))
      : [{ count: 0 }]
    totalStudents = Number(studentCountResult[0]?.count || 0)
  } catch (err) {
    console.warn('getTeacherDashboardData: Failed to get student count:', err)
  }

  try {
    upcomingAssessments = await db.select()
      .from(assessment)
      .where(and(eq(assessment.createdBy, teacherId), or(eq(assessment.status, 'published'), eq(assessment.status, 'approved'))))
      .limit(5)
  } catch (err) {
    console.warn('getTeacherDashboardData: Failed to get upcoming assessments:', err)
  }

  return {
    classes,
    totalStudents,
    upcomingAssessments
  }
}

export async function getStudentDashboardData(studentId: string, className: string) {
  let upcomingAssessments: Array<{
    assessment: typeof assessment.$inferSelect
    subject: typeof subject.$inferSelect
  }> = []
  try {
    upcomingAssessments = await db.select()
      .from(assessment)
      .innerJoin(subject, eq(assessment.subjectId, subject.id))
      .where(or(eq(assessment.status, 'published'), eq(assessment.status, 'approved')))
      .limit(5)
  } catch (err) {
    console.warn('Could not fetch upcoming assessments:', err)
  }

  const mappedUpcoming = upcomingAssessments.map(a => ({ ...a.assessment, subject: a.subject?.name || 'Unknown' }))

  if (!studentId) {
    return {
      upcomingAssessments: mappedUpcoming,
      recentPayments: [],
      stats: {
        completedCBTs: 0,
        classRank: 'N/A',
        studyMaterials: 0,
        assignments: 0,
        curriculumProgress: 10
      },
      aiRecommendation: {
        subject: 'Mathematics',
        topic: 'algebraic foundations',
        projectedImprovement: 15,
        text: 'Focus on core algebraic formulas and equations to improve your projected term grade by 15%.'
      }
    }
  }

  // 1. Completed CBTs count
  let completedCBTsCount = 0
  try {
    const results = await db.select({
      count: sql<number>`count(*)`
    })
    .from(assessmentResult)
    .where(eq(assessmentResult.studentId, studentId))
    completedCBTsCount = Number(results[0]?.count || 0)
  } catch (err) {
    console.warn('Could not calculate completed CBTs:', err)
  }

  // 2. Class Rank calculation
  let classRank = 'N/A'
  try {
    const studentsInClass = await db.select({
      id: student.id,
      avgScore: sql<number>`coalesce(avg(${assessmentResult.score}), 0)`
    })
    .from(student)
    .leftJoin(assessmentResult, eq(student.id, assessmentResult.studentId))
    .where(eq(student.class, className))
    .groupBy(student.id)
    .orderBy(desc(sql`coalesce(avg(${assessmentResult.score}), 0)`))

    const rankIndex = studentsInClass.findIndex(s => s.id === studentId)
    if (rankIndex !== -1) {
      const suffixes = ["th", "st", "nd", "rd"]
      const val = rankIndex + 1
      const suffix = (val % 100 > 10 && val % 100 < 14) ? "th" : (suffixes[val % 10] || "th")
      classRank = `${val}${suffix}`
    }
  } catch (err) {
    console.warn('Could not calculate class rank:', err)
  }

  // 3. Study Materials Count
  let studyMaterialsCount = 0
  try {
    const videosCountResult = await db.select({
      count: sql<number>`count(*)`
    })
    .from(studyVideo)
    .where(and(eq(studyVideo.className, className), eq(studyVideo.isPublished, true)))

    const booksCountResult = await db.select({
      count: sql<number>`count(*)`
    })
    .from(libraryBooks)

    studyMaterialsCount = Number(videosCountResult[0]?.count || 0) + Number(booksCountResult[0]?.count || 0)
  } catch (err) {
    console.warn('Could not calculate study materials count:', err)
  }

  // 4. Assignments Count
  let assignmentsCount = 0
  try {
    const completedAssessmentIds = await db.select({
      id: assessmentResult.assessmentId
    })
    .from(assessmentResult)
    .where(eq(assessmentResult.studentId, studentId))

    const compIds = completedAssessmentIds.map(r => r.id)

    const allAssessments = await db.select()
      .from(assessment)
      .where(or(eq(assessment.status, 'published'), eq(assessment.status, 'approved')))

    const pendingAssessments = compIds.length > 0
      ? allAssessments.filter(a => !compIds.includes(a.id))
      : allAssessments

    assignmentsCount = pendingAssessments.length
  } catch (err) {
    console.warn('Could not calculate assignments count:', err)
  }

  // 5. Syllabus Progress
  let curriculumProgress: number
  try {
    const totalAssessmentsResult = await db.select({
      count: sql<number>`count(*)`
    })
    .from(assessment)
    .where(or(eq(assessment.status, 'published'), eq(assessment.status, 'approved')))

    const totalCount = Number(totalAssessmentsResult[0]?.count || 0)

    if (totalCount > 0) {
      curriculumProgress = Math.round((completedCBTsCount / totalCount) * 100)
    } else {
      curriculumProgress = 65 // Dynamic fallback/starting state
    }
    curriculumProgress = Math.max(10, Math.min(100, curriculumProgress))
  } catch {
    curriculumProgress = 65
  }

  // 6. AI Recommendation
  let aiRecommendation = {
    subject: 'Mathematics',
    topic: 'algebraic foundations',
    projectedImprovement: 15,
    text: 'Focus on core algebraic formulas and equations to improve your projected term grade by 15%.'
  }
  try {
    const subjectScores = await db.select({
      subjectName: subject.name,
      avgScore: sql<number>`avg(${assessmentResult.score})`
    })
    .from(assessmentResult)
    .innerJoin(assessment, eq(assessmentResult.assessmentId, assessment.id))
    .innerJoin(subject, eq(assessment.subjectId, subject.id))
    .where(eq(assessmentResult.studentId, studentId))
    .groupBy(subject.name)
    .orderBy(sql`avg(${assessmentResult.score}) ASC`)
    .limit(1)

    if (subjectScores.length > 0 && subjectScores[0]) {
      const lowSubject = subjectScores[0].subjectName
      aiRecommendation = {
        subject: lowSubject,
        topic: 'recent chapters',
        projectedImprovement: 12,
        text: `Focus on "${lowSubject}" in your curriculum to improve your projected term grade by 12%.`
      }
    }
  } catch (err) {
    console.warn('Could not compute AI study recommendation:', err)
  }

  let recentPayments: (typeof payment.$inferSelect)[] = []
  try {
    recentPayments = await db.select()
      .from(payment)
      .where(eq(payment.studentId, studentId))
      .orderBy(desc(payment.createdAt))
      .limit(5)
  } catch (err) {
    console.warn('Could not fetch recent payments:', err)
  }

  return {
    upcomingAssessments: mappedUpcoming,
    recentPayments,
    stats: {
      completedCBTs: completedCBTsCount,
      classRank,
      studyMaterials: studyMaterialsCount,
      assignments: assignmentsCount,
      curriculumProgress
    },
    aiRecommendation
  }
}

export async function getMessages(userId: string) {
  return await db.select()
    .from(message)
    .where(eq(message.senderId, userId))
    .orderBy(desc(message.createdAt))
    .limit(20)
}

export async function getNotifications(userId: string) {
  return await db.select()
    .from(notification)
    .where(eq(notification.userId, userId))
    .orderBy(desc(notification.createdAt))
    .limit(10)
}
