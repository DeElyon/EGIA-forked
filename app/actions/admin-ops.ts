'use server'

import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import {
  supportTicket,
  dispute,
  user as userTable,
  student,
  payment,
  parent as parentTable,
  teacher as teacherTable,
  assessmentLogs,
  transactionLedger,
  schoolAdminRoles
} from '@/lib/db/schema'
import bcrypt from 'bcryptjs'
import { generateSequentialStaffCode } from '@/lib/admission'
import { eq, and, sql, desc, type SQL } from 'drizzle-orm'
import { randomUUID } from 'crypto'
import { revalidatePath } from 'next/cache'
import { canSchoolAdminAccess } from '@/lib/auth/school-admin-permissions'
import { notifyPaymentConfirmed } from '@/lib/payments/notifications'

async function requireAdmin() {
  const session = await auth.getSession()
  if (!session?.user || session.user.role !== 'ADMIN') throw new Error('Admin authorization is required.')
  return session
}

async function requireSchoolAdminScope(requestedSchoolId?: string) {
  const session = await auth.getSession()
  const user = session?.user
  if (!user || !['ADMIN', 'SCHOOL_ADMIN', 'SUPER_ADMIN'].includes(user.role)) {
    throw new Error('Admin authorization is required.')
  }

  if (user.role === 'SUPER_ADMIN') return requestedSchoolId || null
  if (!user.schoolId || (requestedSchoolId && requestedSchoolId !== user.schoolId)) {
    throw new Error('Forbidden: You can only access data for your own school.')
  }
  return user.schoolId
}

async function requirePaymentAdminScope(action: 'read' | 'update') {
  const schoolId = await requireSchoolAdminScope()
  const user = (await auth.getSession())?.user
  if (user?.role === 'SCHOOL_ADMIN' && !canSchoolAdminAccess(user.adminLevel, action, 'payment')) {
    throw new Error('Your school administrator role does not have permission to manage payments.')
  }
  return schoolId
}

// ===== SUPPORT TICKETS ACTIONS =====
export async function getAdminSupportTickets() {
  const schoolId = await requireSchoolAdminScope()
  if (!schoolId) return []
  const query = db.select({ ticket: supportTicket, userRecord: userTable })
    .from(supportTicket)
    .leftJoin(userTable, eq(userTable.id, supportTicket.userId))
  const list = await query.where(and(eq(supportTicket.schoolId, schoolId), eq(supportTicket.supportType, 'SCHOOL'))).orderBy(desc(supportTicket.createdAt))

  return list.map(({ ticket, userRecord }) => ({
    ...ticket,
    userName: userRecord?.name || ticket.contactName || 'Portal User',
    userEmail: userRecord?.email || ticket.contactEmail || 'N/A',
  })).reduce(async (promise, row) => {
    const acc = await promise
    const { supportTicketReply } = await import('@/lib/db/schema')
    const replies = await db.select().from(supportTicketReply).where(eq(supportTicketReply.ticketId, row.id)).orderBy(desc(supportTicketReply.createdAt))
    acc.push({ ...row, replies })
    return acc
  }, Promise.resolve([] as any[]))
}

export async function replyToSchoolSupportTicket(ticketId: string, messageText: string) {
  const schoolId = await requireSchoolAdminScope()
  const replyText = messageText.trim()
  if (!replyText || replyText.length > 5000) throw new Error('Enter a response of up to 5,000 characters.')
  if (!schoolId) throw new Error('School support is available only within your assigned school.')

  const ticket = await db.query.supportTicket.findFirst({ where: and(
    eq(supportTicket.id, ticketId), eq(supportTicket.schoolId, schoolId), eq(supportTicket.supportType, 'SCHOOL'),
  ) })
  if (!ticket) {
    throw new Error('Support ticket not found in the active school.')
  }
  const actor = (await auth.getSession())!.user!
  await db.insert((await import('@/lib/db/schema')).supportTicketReply).values({ id: randomUUID(), ticketId, senderId: actor.id, message: replyText })
  await db.update(supportTicket).set({ status: 'IN_PROGRESS', updatedAt: new Date() }).where(and(
    eq(supportTicket.id, ticketId), eq(supportTicket.schoolId, schoolId), eq(supportTicket.supportType, 'SCHOOL'),
  ))
  if (ticket.userId) {
    const { sendPushNotification } = await import('@/lib/services/notifications')
    await sendPushNotification({ userId: ticket.userId, eventKey: `school-support-reply:${ticket.id}:${randomUUID()}`, title: `School support replied: ${ticket.ticketNumber}`, body: replyText, type: 'SUPPORT_REPLY', data: { ticketId, ticketNumber: ticket.ticketNumber, schoolId }, link: '/dashboard' })
  }

  revalidatePath('/dashboard/admin/communication/support')
  revalidatePath('/dashboard/super-admin/support')
  return { success: true }
}

// ===== DISPUTES ACTIONS =====
export async function getAdminDisputes() {
  const schoolId = await requireSchoolAdminScope()
  const list = await db.select().from(dispute).orderBy(desc(dispute.createdAt))
  const result: any[] = []
  for (const item of list) {
    const userRecord = await db.query.user.findFirst({
      where: eq(userTable.id, item.raisedById)
    })
    const studentRecord = item.relatedStudentId ? await db.query.student.findFirst({
      where: eq(student.id, item.relatedStudentId)
    }) : null
    const paymentRecord = item.relatedPaymentId ? await db.query.payment.findFirst({
      where: eq(payment.id, item.relatedPaymentId)
    }) : null

    if (
      schoolId &&
      (
        ![userRecord?.schoolId, studentRecord?.schoolId, paymentRecord?.schoolId].some(Boolean) ||
        [userRecord?.schoolId, studentRecord?.schoolId, paymentRecord?.schoolId]
          .some((referencedSchoolId) => referencedSchoolId && referencedSchoolId !== schoolId)
      )
    ) {
      continue
    }

    result.push({
      ...item,
      raisedByName: userRecord?.name || 'Portal User',
      raisedByEmail: userRecord?.email || 'N/A',
      studentName: studentRecord ? `${studentRecord.firstName} ${studentRecord.lastName}` : null,
      paymentAmount: paymentRecord ? paymentRecord.amount : null,
      paymentReference: paymentRecord ? paymentRecord.transactionReference : null
    })
  }
  return result
}

export async function resolveDispute(disputeId: string, resolution: string) {
  const schoolId = await requireSchoolAdminScope()
  if (!resolution) throw new Error('Please provide a resolution note.')

  const complaint = await db.query.dispute.findFirst({ where: eq(dispute.id, disputeId) })
  if (!complaint) throw new Error('Complaint not found.')
  if (schoolId) {
    const reporter = await db.query.user.findFirst({ where: eq(userTable.id, complaint.raisedById) })
    const relatedStudent = complaint.relatedStudentId
      ? await db.query.student.findFirst({ where: eq(student.id, complaint.relatedStudentId) })
      : null
    const relatedPayment = complaint.relatedPaymentId
      ? await db.query.payment.findFirst({ where: eq(payment.id, complaint.relatedPaymentId) })
      : null
    const referencedSchoolIds = [reporter?.schoolId, relatedStudent?.schoolId, relatedPayment?.schoolId]
      .filter((referencedSchoolId): referencedSchoolId is string => Boolean(referencedSchoolId))
    if (!referencedSchoolIds.length || referencedSchoolIds.some((referencedSchoolId) => referencedSchoolId !== schoolId)) {
      throw new Error('Complaint not found in the active school.')
    }
  }

  const result = await db.update(dispute)
    .set({
      status: 'IN_PROGRESS',
      resolution,
      resolvedAt: null,
      updatedAt: new Date()
    })
    .where(eq(dispute.id, disputeId))
    .returning()

  const { sendPushNotification } = await import('@/lib/services/notifications')
  await sendPushNotification({
    userId: complaint.raisedById,
    title: `School update: ${complaint.ticketNumber}`,
    body: resolution.trim(),
    type: 'DISPUTE_REPLY',
    data: { disputeId, ticketNumber: complaint.ticketNumber, schoolId },
    link: '/dashboard',
    eventKey: `dispute-school-reply:${disputeId}:${randomUUID()}`,
  }).catch(error => console.error('Dispute reply notification failed', error))

  revalidatePath('/dashboard/admin/communication/disputes')
  return result[0]
}

// ===== DISCIPLINARY ACTIONS =====
// Direct query to public.disciplinary_records table using raw SQL for maximum robustness
export async function getDisciplinaryStudents() {
  const schoolId = await requireSchoolAdminScope()
  const actor = (await auth.getSession())!.user!
  if (actor.role === 'SCHOOL_ADMIN' && !canSchoolAdminAccess(actor.adminLevel, 'read', 'student')) {
    throw new Error('Your school administrator role cannot access student records.')
  }
  const conditions: SQL[] = []
  if (schoolId) conditions.push(eq(student.schoolId, schoolId))
  if (actor.role === 'SCHOOL_ADMIN' && actor.adminLevel?.startsWith('HOD_')) {
    const department = actor.department?.toLowerCase()
    if (!department) throw new Error('HOD department scope is not configured.')
    conditions.push(sql`lower(${student.department}) = ${department}`)
  }
  return db.query.student.findMany({
    where: conditions.length ? and(...conditions) : undefined,
    columns: { id: true, firstName: true, lastName: true, admissionNumber: true },
    orderBy: (record, { asc }) => [asc(record.firstName), asc(record.lastName)],
    limit: 5000,
  })
}

export async function getAdminDisciplinaryRecords() {
  const schoolId = await requireSchoolAdminScope()
  const actor = (await auth.getSession())!.user!
  if (actor.role === 'SCHOOL_ADMIN' && !canSchoolAdminAccess(actor.adminLevel, 'read', 'student')) {
    throw new Error('Your school administrator role cannot access disciplinary records.')
  }
  const department = actor.role === 'SCHOOL_ADMIN' && actor.adminLevel?.startsWith('HOD_')
    ? actor.department?.toLowerCase() || null
    : null
  if (actor.role === 'SCHOOL_ADMIN' && actor.adminLevel?.startsWith('HOD_') && !department) {
    throw new Error('HOD department scope is not configured.')
  }
  try {
    const records = await db.execute(sql`
      SELECT r.*, s.firstname || ' ' || s.lastname AS student_name, s.admissionnumber, u.name AS reported_by_name
      FROM public.disciplinary_records r
      JOIN public.student s ON s.id = r.student_id::text
      LEFT JOIN public."user" u ON u.id = r.reported_by_id::text
      WHERE (${schoolId}::text IS NULL OR s.schoolid = ${schoolId})
        AND (${department}::text IS NULL OR lower(s.department) = ${department})
      ORDER BY r.created_at DESC
      LIMIT 500
    `)
    return Array.from(records).map((record) => ({
      id: String(record.id || ''),
      incident_type: String(record.incident_type || 'Incident'),
      status: String(record.status || 'PENDING'),
      student_name: String(record.student_name || 'Unknown student'),
      admissionnumber: String(record.admissionnumber || ''),
      description: String(record.description || ''),
      sanction: typeof record.sanction === 'string' ? record.sanction : null,
      notes: typeof record.notes === 'string' ? record.notes : null,
      incident_date: record.incident_date instanceof Date || typeof record.incident_date === 'string' ? record.incident_date : '',
      reported_by_name: typeof record.reported_by_name === 'string' ? record.reported_by_name : null,
    }))
  } catch (err) {
    console.error('Could not load disciplinary cases.', err)
    throw new Error('Disciplinary cases could not be loaded.', { cause: err })
  }
}

export async function createDisciplinaryRecord(data: {
  studentId: string
  incidentType: string
  description: string
  sanction?: string
}) {
  const schoolId = await requireSchoolAdminScope()
  const session = (await auth.getSession())!
  if (session.user.role === 'SCHOOL_ADMIN' && !canSchoolAdminAccess(session.user.adminLevel, 'create', 'student')) {
    throw new Error('Your school administrator role cannot file disciplinary cases.')
  }
  const description = data.description.trim()
  const incidentType = data.incidentType.trim()
  const sanction = data.sanction?.trim() || null
  if (!data.studentId || !incidentType || incidentType.length > 120 || description.length < 5 || description.length > 4000 || (sanction && sanction.length > 500)) {
    throw new Error('Enter a valid incident category, description, and sanction.')
  }
  const target = await db.query.student.findFirst({
    where: and(
      eq(student.id, data.studentId),
      ...(schoolId ? [eq(student.schoolId, schoolId)] : []),
      ...(session.user.role === 'SCHOOL_ADMIN' && session.user.adminLevel?.startsWith('HOD_')
        ? [sql`lower(${student.department}) = ${session.user.department?.toLowerCase() || ''}`]
        : []),
    ),
    columns: { id: true },
  })
  if (!target) throw new Error('Student not found in the active school.')
  const recordId = randomUUID()

  await db.execute(sql`
    INSERT INTO public.disciplinary_records (id, student_id, reported_by_id, incident_date, incident_type, description, sanction, status, created_at, updated_at)
    VALUES (
      ${recordId}::uuid,
      ${data.studentId}::uuid,
      ${session.user.id}::uuid,
      CURRENT_DATE,
      ${incidentType},
      ${description},
      ${sanction},
      'PENDING',
      NOW(),
      NOW()
    )
  `)

  revalidatePath('/dashboard/admin/disciplinary/cases')
  revalidatePath('/dashboard/super-admin/disciplinary')
  return { success: true }
}

export async function resolveDisciplinaryRecord(recordId: string, notes: string) {
  const schoolId = await requireSchoolAdminScope()
  const session = (await auth.getSession())!
  if (session.user.role === 'SCHOOL_ADMIN' && !canSchoolAdminAccess(session.user.adminLevel, 'update', 'student')) {
    throw new Error('Your school administrator role cannot resolve disciplinary cases.')
  }
  const safeNotes = notes.trim()
  if (!safeNotes || safeNotes.length > 4000) throw new Error('Enter resolution notes of up to 4,000 characters.')

  const department = session.user.role === 'SCHOOL_ADMIN' && session.user.adminLevel?.startsWith('HOD_')
    ? session.user.department?.toLowerCase() || null
    : null
  if (session.user.role === 'SCHOOL_ADMIN' && session.user.adminLevel?.startsWith('HOD_') && !department) {
    throw new Error('HOD department scope is not configured.')
  }

  const updated = await db.execute(sql`
    UPDATE public.disciplinary_records
    SET
      status = 'RESOLVED',
      resolved_at = NOW(),
      notes = ${safeNotes},
      updated_at = NOW()
    WHERE id = ${recordId}::uuid
      AND (${schoolId}::text IS NULL OR EXISTS (
        SELECT 1 FROM public.student s
        WHERE s.id = disciplinary_records.student_id::text
          AND (${schoolId}::text IS NULL OR s.schoolid = ${schoolId})
          AND (${department}::text IS NULL OR lower(s.department) = ${department})
      ))
    RETURNING id
  `)
  if (!Array.from(updated).length) throw new Error('Disciplinary case not found in the active school.')

  revalidatePath('/dashboard/admin/disciplinary/cases')
  revalidatePath('/dashboard/super-admin/disciplinary')
  return { success: true }
}

// ===== ADMIN UPDATE USER WALLET & OVERVIEW AMOUNTS =====
export async function updateParentOutstandingFee(parentId: string, amount: string) {
  const schoolId = await requirePaymentAdminScope('update')
  const targetParent = await db.query.parent.findFirst({
    where: schoolId
      ? and(eq(parentTable.id, parentId), eq(parentTable.schoolId, schoolId))
      : eq(parentTable.id, parentId),
  })
  if (!targetParent?.schoolId) throw new Error('Parent account was not found in an active school.')
  const targetSchoolId = targetParent.schoolId

  const num = parseFloat(amount)
  if (!Number.isFinite(num) || num < 0) throw new Error('Please enter a valid amount.')

  const children = await db.query.student.findMany({
    where: and(
      eq(student.parentId, targetParent.id),
      eq(student.schoolId, targetSchoolId),
    ),
  })

  if (children.length === 0) throw new Error('This parent does not have any linked wards to assign fees to.')

  const studentId = children[0].id
  const reference = `FEE-UPDATE-${Date.now()}-${randomUUID().slice(0, 8)}`

  await db.transaction(async (tx) => {
    await tx.update(payment)
      .set({ status: 'failed', updatedAt: new Date() })
      .where(and(
        eq(payment.parentId, targetParent.id),
        eq(payment.schoolId, targetSchoolId),
        eq(payment.status, 'pending'),
        eq(payment.paymentMethod, 'ADMIN'),
      ))

    await tx.insert(payment).values({
      id: randomUUID(),
      schoolId: targetSchoolId,
      studentId,
      parentId: targetParent.id,
      amount: num.toFixed(2),
      feeType: 'tuition',
      paymentMethod: 'ADMIN',
      transactionReference: reference,
      status: 'pending',
      description: 'Updated fee obligation set by school administration.',
      createdAt: new Date(),
      updatedAt: new Date()
    })
  })

  revalidatePath('/dashboard/parent/overview')
  revalidatePath('/dashboard/parent/payments/dashboard')
  return { success: true }
}

export async function getParentsWithPendingFees() {
  const schoolId = await requirePaymentAdminScope('read')
  const parentsList = schoolId
    ? await db.select().from(parentTable).where(eq(parentTable.schoolId, schoolId))
    : await db.select().from(parentTable)
  const result: any[] = []

  for (const p of parentsList) {
    if (!p.schoolId) continue
    const userRecord = await db.query.user.findFirst({
      where: eq(userTable.id, p.userId)
    })

    // Find pending fees
    const pendingPayments = await db.query.payment.findMany({
      where: and(
        eq(payment.parentId, p.id),
        eq(payment.schoolId, p.schoolId),
        eq(payment.status, 'pending')
      )
    })

    const totalPending = pendingPayments.reduce((sum, pay) => sum + parseFloat(pay.amount || '0'), 0)

    result.push({
      ...p,
      name: userRecord ? `${userRecord.name}` : `${p.firstName} ${p.lastName}`,
      email: userRecord?.email || 'N/A',
      totalPending
    })
  }

  return result;
}


// ===== ASSESSMENT LOGS ACTIONS =====
export async function getAdminAssessmentLogs(schoolId?: string) {
  const scopedSchoolId = await requireSchoolAdminScope(schoolId)
  if (scopedSchoolId) {
    return db.select().from(assessmentLogs).where(eq(assessmentLogs.schoolId, scopedSchoolId)).orderBy(desc(assessmentLogs.createdAt)).limit(100)
  }
  return db.select().from(assessmentLogs).orderBy(desc(assessmentLogs.createdAt)).limit(100)
}

export async function logAssessmentAction(data: {
  schoolId: string
  assessmentId?: string
  studentId?: string
  action: string
  metadata?: any
  ipAddress?: string
  userAgent?: string
}) {
  const scopedSchoolId = await requireSchoolAdminScope(data.schoolId)
  if (scopedSchoolId !== data.schoolId) {
    throw new Error('Forbidden: Assessment logs must be recorded for your own school.')
  }

  await db.insert(assessmentLogs).values({
    id: randomUUID(),
    schoolId: data.schoolId,
    assessmentId: data.assessmentId || null,
    studentId: data.studentId || null,
    action: data.action,
    metadata: data.metadata || null,
    ipAddress: data.ipAddress || null,
    userAgent: data.userAgent || null
  })
  revalidatePath('/dashboard/admin/assessments/logs')
}

// ===== TRANSACTION LEDGER ACTIONS =====
export async function getTransactionLedger(schoolId?: string) {
  const scopedSchoolId = await requireSchoolAdminScope(schoolId)
  if (scopedSchoolId) {
    return db.select().from(transactionLedger).where(eq(transactionLedger.schoolId, scopedSchoolId)).orderBy(desc(transactionLedger.createdAt))
  }
  return db.select().from(transactionLedger).orderBy(desc(transactionLedger.createdAt))
}

export async function getRevenueSummary(schoolId?: string) {
  const scopedSchoolId = await requireSchoolAdminScope(schoolId)
  const ledgerRows = scopedSchoolId
    ? await db.select().from(transactionLedger).where(and(eq(transactionLedger.schoolId, scopedSchoolId), eq(transactionLedger.status, 'SUCCESS')))
    : await db.select().from(transactionLedger).where(eq(transactionLedger.status, 'SUCCESS'))

  let totalRevenueIn = 0
  let totalRevenueOut = 0
  const monthlyMap = new Map<string, { in: number; out: number }>()

  for (const row of ledgerRows) {
    const amt = parseFloat(row.amount || '0') || 0
    const monthKey = row.createdAt ? new Date(row.createdAt).toISOString().slice(0, 7) : new Date().toISOString().slice(0, 7)

    if (!monthlyMap.has(monthKey)) {
      monthlyMap.set(monthKey, { in: 0, out: 0 })
    }
    const entry = monthlyMap.get(monthKey)!

    if (row.direction === 'IN') {
      totalRevenueIn += amt
      entry.in += amt
    } else {
      totalRevenueOut += amt
      entry.out += amt
    }
  }

  const monthlyChartData = Array.from(monthlyMap.entries()).map(([month, data]) => ({
    month,
    revenue: data.in,
    expenses: data.out,
    net: data.in - data.out
  })).sort((a, b) => a.month.localeCompare(b.month))

  return {
    totalRevenueIn,
    totalRevenueOut,
    netRevenue: totalRevenueIn - totalRevenueOut,
    monthlyChartData
  }
}

// ===== PAYMENT RECONCILIATION ACTIONS =====
export async function reconcilePaymentAction(paymentId: string, status: 'RECONCILED' | 'DISPUTED') {
  if (typeof paymentId !== 'string' || !paymentId || paymentId.length > 80 ||
    !['RECONCILED', 'DISPUTED'].includes(status)) {
    throw new Error('Invalid payment reconciliation request.')
  }
  const schoolScope = await requireSchoolAdminScope()
  const actor = await auth.getSession()
  if (!actor?.user) throw new Error('Unauthorized')
  if (actor.user.role === 'SCHOOL_ADMIN' && !canSchoolAdminAccess(actor.user.adminLevel, 'update', 'payment')) {
    throw new Error('Forbidden: Your school administrator role cannot reconcile payments.')
  }

  const paymentRecord = await db.query.payment.findFirst({
    where: schoolScope
      ? and(eq(payment.id, paymentId), eq(payment.schoolId, schoolScope))
      : eq(payment.id, paymentId),
  })
  if (!paymentRecord) throw new Error('Payment record not found')
  if (paymentRecord.paymentMethod.toUpperCase() === 'PAYSTACK') {
    throw new Error('Online payments must be confirmed before reconciliation.')
  }
  if (paymentRecord.status !== 'pending') throw new Error('Only pending manual payments can be reconciled.')

  await db.transaction(async (tx) => {
    const now = new Date()
    const updated = await tx.update(payment).set({
      reconciliationStatus: status,
      reconciledBy: actor.user.id,
      reconciledAt: now,
      status: status === 'RECONCILED' ? 'success' : 'failed',
      paidAt: status === 'RECONCILED' ? now : paymentRecord.paidAt,
      paymentDate: status === 'RECONCILED' ? (paymentRecord.paymentDate || now) : paymentRecord.paymentDate,
      updatedAt: now,
    }).where(and(
      eq(payment.id, paymentId),
      eq(payment.status, 'pending'),
      schoolScope ? eq(payment.schoolId, schoolScope) : undefined,
    )).returning({ id: payment.id })
    if (!updated.length) throw new Error('Payment is no longer pending.')

    if (status === 'RECONCILED' && paymentRecord.schoolId && paymentRecord.studentId && typeof paymentRecord.feeType === 'string' &&
      ['registration', 'STUDENT_4MONTH_REGISTRATION'].includes(paymentRecord.feeType)) {
      await tx.update(student).set({
        registrationStatus: 'ACTIVE',
        lastRegistrationFeePaidAt: now,
        registrationDueDate: new Date(now.getTime() + 120 * 24 * 60 * 60 * 1000),
        updatedAt: now,
      }).where(and(
        eq(student.id, paymentRecord.studentId),
        eq(student.schoolId, paymentRecord.schoolId),
      ))
    }

    if (status === 'RECONCILED' && paymentRecord.schoolId) {
      await tx.insert(transactionLedger).values({
        id: randomUUID(),
        schoolId: paymentRecord.schoolId,
        studentId: paymentRecord.studentId,
        type: paymentRecord.feeType?.toUpperCase() || 'FEE_PAYMENT',
        direction: 'IN',
        amount: paymentRecord.amount,
        reference: paymentRecord.transactionReference || `REC-${Date.now()}`,
        gateway: 'SCHOOL_ACCOUNT',
        status: 'SUCCESS',
        description: `Reconciled payment: ${paymentRecord.description || 'Manual transfer'}`,
      }).onConflictDoNothing()
    }
  })

  if (status === 'RECONCILED') await notifyPaymentConfirmed(paymentRecord.id)
  revalidatePath('/dashboard/admin/finance/ledger')
  revalidatePath('/dashboard/admin/finance/reconciliation')
  return { success: true }
}

// ===== SCHOOL ADMIN ROLES ACTIONS =====
export async function assignSchoolAdminRole(data: {
  schoolId: string
  userId: string
  level: 'PRIMARY_ADMIN' | 'VICE_PRINCIPAL_ACADEMICS' | 'VICE_PRINCIPAL_ADMIN' | 'HOD_SCIENCE' | 'HOD_ARTS' | 'HOD_COMMERCIAL'
  department?: string
}) {
  const scopedSchoolId = await requireSchoolAdminScope(data.schoolId)
  if (scopedSchoolId && scopedSchoolId !== data.schoolId) {
    throw new Error('Forbidden: You can only manage administrator roles for your own school.')
  }

  const targetUser = await db.query.user.findFirst({ where: eq(userTable.id, data.userId) })
  if (targetUser?.schoolId && targetUser.schoolId !== data.schoolId) {
    throw new Error('Forbidden: The selected user belongs to a different school.')
  }

  await db.insert(schoolAdminRoles).values({
    id: randomUUID(),
    schoolId: data.schoolId,
    userId: data.userId,
    level: data.level,
    department: data.department || null,
    isActive: true
  }).onConflictDoUpdate({
    target: [schoolAdminRoles.schoolId, schoolAdminRoles.userId],
    set: {
      level: data.level,
      department: data.department || null,
      isActive: true
    }
  })

  revalidatePath('/dashboard/admin/settings/roles')
  return { success: true }
}

export async function getSchoolAdminRoles(schoolId: string) {
  const scopedSchoolId = await requireSchoolAdminScope(schoolId)
  return db.select().from(schoolAdminRoles).where(and(eq(schoolAdminRoles.schoolId, scopedSchoolId || schoolId), eq(schoolAdminRoles.isActive, true)))
}

// ===== RESILIENCE & OPERATIONAL HEALTH ACTIONS =====
export async function runSystemDataIntegrityAuditAction() {
  await requireAdmin()
  const unlinkedStudentsCount = await db.select({ count: sql<number>`count(*)` }).from(student).where(sql`schoolid IS NULL`)
  const unlinkedTeachersCount = await db.select({ count: sql<number>`count(*)` }).from(teacherTable).where(sql`schoolid IS NULL`)
  const unlinkedParentsCount = await db.select({ count: sql<number>`count(*)` }).from(parentTable).where(sql`schoolid IS NULL`)
  const pendingPaymentsCount = await db.select({ count: sql<number>`count(*)` }).from(payment).where(eq(payment.status, 'pending'))

  return {
    success: true,
    integritySummary: {
      unlinkedStudents: Number(unlinkedStudentsCount[0]?.count || 0),
      unlinkedTeachers: Number(unlinkedTeachersCount[0]?.count || 0),
      unlinkedParents: Number(unlinkedParentsCount[0]?.count || 0),
      pendingPayments: Number(pendingPaymentsCount[0]?.count || 0),
      auditTimestamp: new Date().toISOString(),
    }
  }
}

export async function processPendingOutboxQueueAction() {
  await requireAdmin()
  const { getPendingOutboxEvents, markOutboxEventProcessed } = await import('@/lib/resilience')
  const pendingEvents = getPendingOutboxEvents()
  let processedCount = 0

  for (const event of pendingEvents) {
    try {
      markOutboxEventProcessed(event.id)
      processedCount++
    } catch (err) {
      console.warn(`Failed processing outbox event ${event.id}:`, err)
    }
  }

  return {
    success: true,
    processedCount,
    remainingPending: getPendingOutboxEvents().length,
  }
}
