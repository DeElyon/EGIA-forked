'use server'

import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import {
  user as userTable,
  student,
  teacher,
  parent as parentTable,
  userRole,
  academicSession,
  term,
  class_,
  payment,
  promotionHistory,
  paymentInstallment,
  feeStructure,
  schoolAdminRoles,
  school,
  transactionLedger,
} from '@/lib/db/schema'
import { eq, sql, and, count, notInArray } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { checkPermission } from '@/lib/abac'
import { canSchoolAdminAccess } from '@/lib/auth/school-admin-permissions'
import { randomUUID } from 'crypto'
import { generateAdmissionNumber, isValidAdmissionNumber, isValidStaffId } from '@/lib/id'
import { generateSequentialAdmissionNumber, generateSequentialStaffCode } from '@/lib/admission'
import { studentEnrollmentSchema } from '@/lib/validators/student.schema'
import { initializePaystackPayment } from '@/lib/payments/service'
import { notifyPaymentStatus } from '@/lib/payments/notifications'
import { generateTemporaryPassword } from '@/lib/onboarding-credentials'
import { sendSchoolAccountEmail } from '@/lib/mailer'
import { formatFullName } from '@/lib/user/name'

const STUDENT_REGISTRATION_FEE = 2000
const PAYSTACK_GATEWAY_FEE = 161.25

async function getUserId() {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Unauthorized')
  return session.user.id
}

async function getUserRoleData(userId: string) {
  return await db.query.userRole.findFirst({
    where: eq(userRole.userId, userId),
  })
}

async function getAdminSchoolId(): Promise<string> {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Unauthorized')

  if (session.user.schoolId) return session.user.schoolId

  const userRec = await db.query.user.findFirst({
    where: eq(userTable.id, session.user.id),
  })

  if (userRec?.schoolId) return userRec.schoolId

  const adminRoleRec = await db.query.schoolAdminRoles.findFirst({
    where: and(
      eq(schoolAdminRoles.userId, session.user.id),
      eq(schoolAdminRoles.isActive, true),
    ),
  })

  if (adminRoleRec?.schoolId) return adminRoleRec.schoolId

  const parentRec = await db.query.parent.findFirst({ where: eq(parentTable.userId, session.user.id) })
  if (parentRec?.schoolId) return parentRec.schoolId

  const teacherRec = await db.query.teacher.findFirst({ where: eq(teacher.userId, session.user.id) })
  if (teacherRec?.schoolId) return teacherRec.schoolId

  throw new Error('School identity context missing for administrative action.')
}

async function checkAdminPermission(action: any, resource: any) {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Unauthorized')

  const hasPermission = await checkPermission(
    session.user.id,
    session.user.role,
    action,
    resource,
    {
      schoolId: session.user.schoolId,
      department: session.user.department,
    }
  )

  if (!hasPermission) throw new Error('Permission denied')
  return true
}

export async function createStudent(data: any) {
  const validated = studentEnrollmentSchema.safeParse(data)
  if (!validated.success) throw new Error(validated.error.issues[0]?.message || 'Invalid student enrollment data')
  data = validated.data
  const session = await auth.getSession()
  if (!session) throw new Error('Unauthorized')

  const actorRole = session.user.role

  if (actorRole !== 'ADMIN' && actorRole !== 'SCHOOL_ADMIN' && actorRole !== 'PARENT') {
    throw new Error('Permission denied')
  }

  const shouldInitializeRegistrationCheckout = actorRole === 'PARENT' || actorRole === 'SCHOOL_ADMIN'
  const registrationReference = shouldInitializeRegistrationCheckout ? `EL-PARENT-REG-${Date.now()}-${randomUUID().slice(0, 8)}` : null
  const studentEmail = typeof data.studentEmail === 'string' ? data.studentEmail.trim().toLowerCase() : ''
  if (actorRole === 'SCHOOL_ADMIN' && !studentEmail) {
    throw new Error('A student login email is required when the school registers a student.')
  }
  const adminSchoolId = actorRole === 'PARENT' ? null : await getAdminSchoolId()
  let studentUserId: string | null = null
  let temporaryPassword: string | null = null
  let supabaseAdmin: ReturnType<typeof import('@supabase/supabase-js').createClient> | null = null

  if (studentEmail) {
    if (actorRole !== 'ADMIN' && actorRole !== 'SCHOOL_ADMIN') throw new Error('Only school administrators can create student login accounts.')
    if (await db.query.user.findFirst({ where: eq(userTable.email, studentEmail) })) {
      throw new Error('A student account already exists for this email address.')
    }
    const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
    if (!secretKey) throw new Error('Student account provisioning is unavailable because Supabase authentication is not configured.')
    const { createClient: createSupabaseAdminClient } = await import('@supabase/supabase-js')
    supabaseAdmin = createSupabaseAdminClient(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://dummy.supabase.co', secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    studentUserId = randomUUID()
    temporaryPassword = generateTemporaryPassword()
    const authResult = await supabaseAdmin.auth.admin.createUser({
      id: studentUserId,
      email: studentEmail,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: {
        full_name: `${data.firstName} ${data.lastName}`,
        role: 'STUDENT',
        school_id: adminSchoolId,
        must_change_password: true,
      },
      app_metadata: { must_change_password: true },
    })
    if (authResult.error || !authResult.data.user?.id) {
      throw new Error(`Failed to create student account: ${authResult.error?.message || 'Unknown error'}`)
    }
    studentUserId = authResult.data.user.id
  }

  let newStudent
  try {
    newStudent = await db.transaction(async (tx) => {
    let parentId: string | null = null
    let schoolId: string | null

    if (actorRole === 'PARENT') {
      const parentProfile = await tx.query.parent.findFirst({
        where: eq(parentTable.userId, session.user.id)
      })
      if (!parentProfile) throw new Error('Parent profile not found for current session')
      parentId = parentProfile.id
      schoolId = parentProfile.schoolId || null

      const linkedCount = await tx.select({ value: count() }).from(student).where(eq(student.parentId, parentId))
      if ((linkedCount[0]?.value || 0) >= 5) throw new Error('A parent account can be linked to a maximum of 5 children.')
    } else {
      const scopedSchoolId = adminSchoolId
      if (!scopedSchoolId) throw new Error('School identity context missing for administrative action.')
      schoolId = scopedSchoolId
      if (actorRole === 'SCHOOL_ADMIN' && session.user.adminLevel?.startsWith('HOD_')) {
        const assignedDepartment = session.user.department?.toLowerCase()
        if (!assignedDepartment || data.department?.toLowerCase() !== assignedDepartment) {
          throw new Error('HODs can only enroll students in their assigned department.')
        }
      }
      if (data.parentId) {
        const pRec = await tx.query.parent.findFirst({
          where: and(eq(parentTable.id, data.parentId), eq(parentTable.schoolId, scopedSchoolId))
        })
        if (!pRec) throw new Error('Parent profile not found in this school.')
        parentId = pRec.id
      } else if (actorRole === 'SCHOOL_ADMIN') {
        const guardianEmail = typeof data.email === 'string' ? data.email.trim().toLowerCase() : ''
        if (!guardianEmail) throw new Error('Register a parent account and enter its email to link this student.')
        const [registeredParent] = await tx.select({ id: parentTable.id })
          .from(parentTable)
          .innerJoin(userTable, eq(userTable.id, parentTable.userId))
          .where(and(eq(userTable.email, guardianEmail), eq(parentTable.schoolId, scopedSchoolId)))
          .limit(1)
        if (!registeredParent) throw new Error('The guardian email must belong to a parent account registered in this school.')
        parentId = registeredParent.id
      }
    }

    const schoolRecord = schoolId
      ? await tx.query.school.findFirst({ where: eq(school.id, schoolId) })
      : null
    const admissionNumber = data.admissionNumber?.trim().toUpperCase() ||
      (schoolId ? await generateSequentialAdmissionNumber(schoolId, data.class) : generateAdmissionNumber(data.class))
    if (!isValidAdmissionNumber(admissionNumber, data.class, schoolRecord?.code)) {
      throw new Error('Admission number must match the school prefix and learner level: XXXX-P-###### for Primary 3–6 or XXXX-S-###### for JSS1–SSS3.')
    }
    const studentId = randomUUID()

    const newStudent = (await tx.insert(student).values({
      id: studentId,
      userId: studentUserId,
      schoolId,
      firstName: data.firstName,
      lastName: data.lastName,
      class: data.class,
      department: data.department || null,
      admissionNumber,
      gender: data.gender || 'Male',
      parentId,
      isActive: true,
      termId: data.termId,
      sessionId: data.sessionId,
    }).returning())[0]

    if (studentUserId && studentEmail) {
      await tx.insert(userTable).values({
        id: studentUserId,
        email: studentEmail,
        name: `${data.firstName} ${data.lastName}`,
        schoolId,
        mustChangePassword: true,
      })
      await tx.insert(userRole).values({
        id: randomUUID(),
        userId: studentUserId,
        role: 'STUDENT',
      })
    }

    if (actorRole === 'ADMIN') {
      await tx.insert(payment).values({
        id: randomUUID(), schoolId, studentId, parentId: parentId || null, amount: '0.00', feeType: 'registration',
        paymentMethod: 'ADMIN', transactionReference: `ADMIN-ADMISSION-${studentId}`,
        status: 'success', paymentDate: new Date(), paidAt: new Date(),
        description: 'Admission provisioned by school administration — registration fee waived.',
      })
    } else {
      await tx.update(student).set({ registrationStatus: 'PENDING_PAYMENT' }).where(eq(student.id, studentId))
    }

    revalidatePath('/dashboard/admin/users/students/list')
    revalidatePath('/dashboard/parent/children/list')
    return newStudent
    })
  } catch (error) {
    if (studentUserId && supabaseAdmin) {
      const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(studentUserId)
      if (deleteError) console.error('Could not roll back student authentication after registration failed.', deleteError)
    }
    throw error
  }

  let emailDeliveryFailed = false
  if (studentUserId && studentEmail && temporaryPassword && newStudent.schoolId) {
    const schoolRecord = await db.query.school.findFirst({ where: eq(school.id, newStudent.schoolId) })
    try {
      await sendSchoolAccountEmail({
        to: studentEmail,
        name: formatFullName({
          firstName: newStudent.firstName,
          middleName: newStudent.middleName,
          lastName: newStudent.lastName,
        }),
        role: 'STUDENT',
        schoolName: schoolRecord?.name || 'your school',
        schoolLogoUrl: schoolRecord?.logoUrl,
        accountIdentifier: newStudent.admissionNumber,
        temporaryPassword,
      })
    } catch (error) {
      emailDeliveryFailed = true
      console.error('Student onboarding email could not be delivered.', { recipient: studentEmail, error })
    }
  }

  if (!registrationReference) return { ...newStudent, emailDeliveryFailed }
  const studentFullName = formatFullName({
    firstName: newStudent.firstName,
    middleName: newStudent.middleName,
    lastName: newStudent.lastName,
  })
  const linkedParent = actorRole === 'SCHOOL_ADMIN' && newStudent.parentId && newStudent.schoolId
    ? await db.query.parent.findFirst({ where: and(eq(parentTable.id, newStudent.parentId), eq(parentTable.schoolId, newStudent.schoolId)) })
    : null
  const linkedParentUser = linkedParent
    ? await db.query.user.findFirst({ where: eq(userTable.id, linkedParent.userId) })
    : null
  const customerEmail = actorRole === 'PARENT' || !newStudent.parentId ? session.user.email : linkedParentUser?.email
  if (!customerEmail) throw new Error('A valid parent account email is required to start payment.')
  const initResult = await initializePaystackPayment({
    reference: registrationReference,
    amount: STUDENT_REGISTRATION_FEE + PAYSTACK_GATEWAY_FEE,
    currency: 'NGN',
    customerName: studentFullName,
    customerPhone: linkedParent?.phoneNumber || newStudent.phoneNumber || '',
    customerEmail,
    description: `Student registration fee for ${studentFullName} (₦${STUDENT_REGISTRATION_FEE.toFixed(2)} plus payment processing fee ₦${PAYSTACK_GATEWAY_FEE.toFixed(2)})`,
    redirectUrl: `${(process.env.NEXT_SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')}/payment/return?reference=${encodeURIComponent(registrationReference)}`,
    schoolId: newStudent.schoolId,
    studentId: newStudent.id,
    feeType: 'registration',
    metadata: { schoolId: newStudent.schoolId, studentId: newStudent.id, feeType: 'registration' },
  })
  return { ...newStudent, checkoutUrl: initResult.checkoutUrl, emailDeliveryFailed }
}

export async function getPendingPayments() {
  await checkAdminPermission('read', 'payment')
  const schoolId = await getAdminSchoolId()
  return await db.query.payment.findMany({
    where: and(
      eq(payment.schoolId, schoolId),
      eq(payment.status, 'pending'),
      notInArray(payment.paymentMethod, ['PAYSTACK']),
    ),
    with: {
       student: true
    }
  })
}

export async function getAllPaymentsWithStudents() {
  await checkAdminPermission('read', 'payment')
  const schoolId = await getAdminSchoolId()
  const paymentsList = await db.query.payment.findMany({
    where: eq(payment.schoolId, schoolId),
    with: {
       student: true,
       parent: {
         with: {
           user: true
         }
       }
    },
    orderBy: (p, { desc }) => [desc(p.createdAt)]
  })

  const schoolFeeStructures = await db.query.feeStructure.findMany({
    where: eq(feeStructure.schoolId, schoolId)
  })

  return {
    payments: paymentsList,
    feeStructures: schoolFeeStructures
  }
}

export async function verifyPayment(paymentId: string, status: 'success' | 'failed') {
  await checkAdminPermission('update', 'payment')
  const schoolId = await getAdminSchoolId()

  const updatedPayment = await db.transaction(async (tx) => {
    const existingPayment = await tx.query.payment.findFirst({
      where: and(eq(payment.id, paymentId), eq(payment.schoolId, schoolId))
    })

    if (!existingPayment) throw new Error('Payment record not found or tenant mismatch.')
    if (existingPayment.status !== 'pending') throw new Error('Only pending payments can be reviewed.')
    if (existingPayment.paymentMethod.toUpperCase() === 'PAYSTACK') {
      throw new Error('Online payments must be confirmed before reconciliation.')
    }

    const result = await tx.update(payment)
      .set({
        status,
        paidAt: status === 'success' ? new Date() : null,
        updatedAt: new Date()
      })
      .where(and(
        eq(payment.id, paymentId),
        eq(payment.schoolId, schoolId),
        eq(payment.status, 'pending'),
        notInArray(payment.paymentMethod, ['PAYSTACK']),
      ))
      .returning()

    if (!result[0]) throw new Error('Payment is no longer pending or requires payment confirmation.')

    if (result[0]?.feeType === 'registration' && status === 'success') {
      await tx.update(student)
        .set({ registrationStatus: 'ACTIVE', updatedAt: new Date() })
        .where(and(eq(student.id, result[0].studentId), eq(student.schoolId, schoolId)))
    }
    if (result[0].transactionReference) {
      await tx.insert(transactionLedger).values({
        id: randomUUID(),
        schoolId,
        studentId: result[0].studentId,
        type: result[0].feeType?.toLowerCase().includes('registration') ? 'REGISTRATION_FEE' : 'FEE_PAYMENT',
        direction: 'IN',
        amount: result[0].amount,
        currency: 'NGN',
        reference: result[0].transactionReference,
        gateway: 'SCHOOL_ACCOUNT',
        status: status === 'success' ? 'SUCCESS' : 'FAILED',
        description: result[0].description,
        confirmationMethod: 'SCHOOL_ACCOUNT',
        metadata: { paymentId: result[0].id, feeType: result[0].feeType },
        createdAt: result[0].createdAt,
        updatedAt: new Date(),
      }).onConflictDoUpdate({
        target: transactionLedger.reference,
        set: { status: status === 'success' ? 'SUCCESS' : 'FAILED', updatedAt: new Date() },
      })
    }

    revalidatePath('/dashboard/admin/finance/fees/pending')
    return result[0]
  })
  await notifyPaymentStatus(updatedPayment.id, status)
  return updatedPayment
}

export async function getAdminDashboardStats() {
  const userId = await getUserId()
  const roleData = await getUserRoleData(userId)
  if (roleData?.role !== 'ADMIN' && roleData?.role !== 'SCHOOL_ADMIN' && roleData?.role !== 'SUPER_ADMIN') {
    throw new Error('Permission denied')
  }

  const schoolId = await getAdminSchoolId()

  const [studentCount] = await db.select({ count: sql<number>`count(*)` }).from(student).where(eq(student.schoolId, schoolId))
  const [teacherCount] = await db.select({ count: sql<number>`count(*)` }).from(teacher).where(eq(teacher.schoolId, schoolId))
  const [parentCount] = await db.select({ count: sql<number>`count(*)` }).from(parentTable).where(eq(parentTable.schoolId, schoolId))
  const [revenue] = await db.select({ sum: sql<string>`sum(amount)` }).from(payment).where(and(eq(payment.schoolId, schoolId), eq(payment.status, 'success')))

  return {
    totalStudents: Number(studentCount?.count ?? 0),
    totalTeachers: Number(teacherCount?.count ?? 0),
    totalParents: Number(parentCount?.count ?? 0),
    revenue: revenue?.sum || '0',
    activeCBTs: 0
  }
}

export async function createAcademicSession(name: string, startDate: any, endDate: any) {
  await checkAdminPermission('create', 'academicSession')

  const start = new Date(startDate)
  const end = new Date(endDate)

  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) {
    throw new Error('Invalid academic session date range. End date must be after start date.')
  }

  const startStr = start.toISOString().split('T')[0]
  const endStr = end.toISOString().split('T')[0]

  return await db.transaction(async (tx) => {
    await tx.update(academicSession).set({ isCurrent: false })

    return (await tx.insert(academicSession).values({
      id: randomUUID(),
      name,
      startDate: startStr,
      endDate: endStr,
      isCurrent: true,
    } as any).returning())
  })
}

export async function createTerm(sessionId: string, name: string, startDate: any, endDate: any) {
  await checkAdminPermission('create', 'term')

  const existingSession = await db.query.academicSession.findFirst({
    where: eq(academicSession.id, sessionId)
  })

  if (!existingSession) throw new Error('Academic session not found.')

  const start = new Date(startDate)
  const end = new Date(endDate)

  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) {
    throw new Error('Invalid term date range. End date must be after start date.')
  }

  const startStr = start.toISOString().split('T')[0]
  const endStr = end.toISOString().split('T')[0]

  return await db.transaction(async (tx) => {
    await tx.update(term).set({ isCurrent: false }).where(eq(term.sessionId, sessionId))

    return (await tx.insert(term).values({
      id: randomUUID(),
      sessionId,
      name,
      startDate: startStr,
      endDate: endStr,
      isCurrent: true,
    } as any).returning())
  })
}

export async function getAllStudents() {
  await checkAdminPermission('read', 'student')
  const schoolId = await getAdminSchoolId()
  const session = await auth.getSession()
  if (session?.user.role === 'SCHOOL_ADMIN' && session.user.adminLevel?.startsWith('HOD_')) {
    const department = session.user.department?.toLowerCase()
    if (!department) throw new Error('HOD department scope is not configured.')
    return db.query.student.findMany({
      where: and(eq(student.schoolId, schoolId), sql`lower(${student.department}) = ${department}`),
    })
  }
  return db.query.student.findMany({ where: eq(student.schoolId, schoolId) })
}

export async function getAllTeachers() {
  await checkAdminPermission('read', 'teacher')
  const schoolId = await getAdminSchoolId()
  const session = await auth.getSession()
  if (session?.user.role === 'SCHOOL_ADMIN' && session.user.adminLevel?.startsWith('HOD_')) {
    const department = session.user.department?.toLowerCase()
    if (!department) throw new Error('HOD department scope is not configured.')
    return db.query.teacher.findMany({
      where: and(eq(teacher.schoolId, schoolId), sql`lower(${teacher.department}) = ${department}`),
    })
  }
  return db.query.teacher.findMany({ where: eq(teacher.schoolId, schoolId) })
}

export async function getAllParents() {
  await checkAdminPermission('read', 'parent')
  const schoolId = await getAdminSchoolId()
  return db.query.parent.findMany({ where: eq(parentTable.schoolId, schoolId) })
}

export async function getEligibleStudents() {
  await checkAdminPermission('read', 'student')
  const schoolId = await getAdminSchoolId()
  const session = await auth.getSession()
  if (session?.user.role === 'SCHOOL_ADMIN' && session.user.adminLevel?.startsWith('HOD_')) {
    const department = session.user.department?.toLowerCase()
    if (!department) throw new Error('HOD department scope is not configured.')
    return db.query.student.findMany({
      where: and(eq(student.schoolId, schoolId), sql`lower(${student.department}) = ${department}`),
    })
  }
  return db.query.student.findMany({ where: eq(student.schoolId, schoolId) })
}

export async function promoteStudents(studentIds: string[], targetClass: string, reason: string, adminComment: string) {
  const userId = await getUserId()
  await checkAdminPermission('publish', 'student')
  const schoolId = await getAdminSchoolId()

  return await db.transaction(async (tx) => {
    const results: any[] = []
    for (const id of studentIds) {
      const studentData = await tx.query.student.findFirst({
        where: and(eq(student.id, id), eq(student.schoolId, schoolId))
      })

      if (!studentData) continue

      await tx.insert(promotionHistory).values({
        id: randomUUID(),
        studentId: id,
        fromClass: studentData.class,
        toClass: targetClass,
        type: 'PROMOTION',
        reason,
        adminComment,
        performedBy: userId
      })

      const updated = await tx.update(student)
        .set({ class: targetClass, updatedAt: new Date() })
        .where(and(eq(student.id, id), eq(student.schoolId, schoolId)))
        .returning()

      results.push(updated[0])
    }

    revalidatePath('/dashboard/admin/users/students')
    return results
  })
}

export async function demoteStudent(studentId: string, targetClass: string, reason: string, adminComment: string) {
  const userId = await getUserId()
  await checkAdminPermission('publish', 'student')
  const schoolId = await getAdminSchoolId()

  return await db.transaction(async (tx) => {
    const studentData = await tx.query.student.findFirst({
      where: and(eq(student.id, studentId), eq(student.schoolId, schoolId))
    })

    if (!studentData) throw new Error('Student not found in current school tenant')

    await tx.insert(promotionHistory).values({
      id: randomUUID(),
      studentId,
      fromClass: studentData.class,
      toClass: targetClass,
      type: 'DEMOTION',
      reason,
      adminComment,
      performedBy: userId
    })

    const updated = await tx.update(student)
      .set({ class: targetClass, updatedAt: new Date() })
      .where(and(eq(student.id, studentId), eq(student.schoolId, schoolId)))
      .returning()

    revalidatePath('/dashboard/admin/users/students')
    return updated[0]
  })
}

export async function createInstallmentPlan(paymentId: string, totalAmount: number, numberOfInstallments: number = 10) {
  await checkAdminPermission('create', 'payment')
  const schoolId = await getAdminSchoolId()

  const targetPayment = await db.query.payment.findFirst({
    where: and(eq(payment.id, paymentId), eq(payment.schoolId, schoolId))
  })

  if (!targetPayment) throw new Error('Payment record not found or tenant mismatch.')

  const installmentAmount = (totalAmount / numberOfInstallments).toFixed(2)
  const installments: any[] = []
  const intervalDays = Math.floor(90 / numberOfInstallments)

  for (let i = 1; i <= numberOfInstallments; i++) {
    const dueDate = new Date()
    dueDate.setDate(dueDate.getDate() + (i * intervalDays))

    installments.push({
      id: randomUUID(),
      paymentId,
      amount: installmentAmount,
      dueDate: dueDate.toISOString().split('T')[0],
      installmentNumber: i,
      status: 'pending'
    })
  }

  const results = await db.insert(paymentInstallment).values(installments as any).returning()
  revalidatePath('/dashboard/parent/payments')
  return results
}

export async function createTeacher(data: any) {
  await checkAdminPermission('create', 'teacher')
  const schoolId = await getAdminSchoolId()
  const session = await auth.getSession()
  const departmentMap: Record<string, string> = {
    science: 'Science',
    arts: 'Arts',
    commercial: 'Commercial',
  }
  const department = typeof data.department === 'string'
    ? departmentMap[data.department.trim().toLowerCase()]
    : undefined
  if (data.department && !department) throw new Error('Choose a valid teacher department.')
  if (session?.user.role === 'SCHOOL_ADMIN' && session.user.adminLevel?.startsWith('HOD_')) {
    if (!department || department.toLowerCase() !== session.user.department?.toLowerCase()) {
      throw new Error('HODs can only register teachers in their assigned department.')
    }
  }

  const email = (data.email || '').trim().toLowerCase()
  if (!email) throw new Error('Teacher email address is required')
  if (await db.query.user.findFirst({ where: eq(userTable.email, email) })) {
    throw new Error('An account already exists for this email address.')
  }

  const schoolRecord = await db.query.school.findFirst({ where: eq(school.id, schoolId) })
  const staffCode = data.staffCode?.trim().toUpperCase() || await generateSequentialStaffCode(schoolId)
  if (!isValidStaffId(staffCode, schoolRecord?.code)) {
    throw new Error('Staff ID must match this school’s registration code.')
  }
  let userId: string = randomUUID()
  const temporaryPassword = generateTemporaryPassword()

  const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
  if (!secretKey) throw new Error('Teacher account provisioning is unavailable because Supabase authentication is not configured.')
  const { createClient: createSupabaseAdminClient } = await import('@supabase/supabase-js')
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://dummy.supabase.co'
  const adminClient = createSupabaseAdminClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const authRes = await adminClient.auth.admin.createUser({
    id: userId,
    email,
    password: temporaryPassword,
    email_confirm: true,
    user_metadata: {
      full_name: `${data.firstName} ${data.lastName}`,
      role: 'TEACHER',
      staff_code: staffCode,
      school_id: schoolId,
      must_change_password: true,
    },
    app_metadata: { must_change_password: true },
  })

  if (authRes.error || !authRes.data?.user?.id) {
    throw new Error(`Failed to create teacher account in Supabase Auth: ${authRes.error?.message || 'Unknown error'}`)
  }
  userId = authRes.data.user.id

  let insertedTeacher
  try {
    insertedTeacher = await db.transaction(async (tx) => {
    await tx.insert(userTable).values({
      id: userId,
      email: email,
      name: `${data.firstName} ${data.lastName}`,
      schoolId: schoolId,
      mustChangePassword: true,
    }).onConflictDoNothing()

    await tx.insert(userRole).values({
      id: randomUUID(),
      userId: userId,
      role: 'TEACHER',
    }).onConflictDoNothing()

    const insertedTeacher = (await tx.insert(teacher).values({
      id: randomUUID(),
      userId: userId,
      schoolId: schoolId,
      department: department || null,
      firstName: data.firstName,
      lastName: data.lastName,
      phoneNumber: data.phoneNumber || data.phone || null,
      gender: data.gender || 'Male',
      staffCode: staffCode,
      type: data.type || 'FULL_TIME',
      isClassTeacher: Boolean(data.isClassTeacher),
      assignedClassId: data.assignedClassId || null,
      daysPresent: Array.isArray(data.daysPresent) ? data.daysPresent : [],
      applicationLetterUrl: data.applicationLetterUrl || null,
      cvUrl: data.cvUrl || null,
      qualification: data.qualification || null,
      specialization: data.specialization || null,
      handlingClasses: Array.isArray(data.handlingClasses) ? data.handlingClasses : [],
      teachingSubjects: Array.isArray(data.teachingSubjects) ? data.teachingSubjects : [],
      status: 'APPROVED',
      isActive: true,
    } as any).returning())[0]

    revalidatePath('/dashboard/admin/users/teachers/list')
    return insertedTeacher
    })
  } catch (error) {
    await adminClient.auth.admin.deleteUser(userId)
    throw error
  }

  let emailDeliveryFailed = false
  try {
    await sendSchoolAccountEmail({
      to: email,
      name: `${data.firstName} ${data.lastName}`,
      role: 'TEACHER',
      schoolName: schoolRecord?.name || 'your school',
      schoolLogoUrl: schoolRecord?.logoUrl,
      accountIdentifier: staffCode,
      temporaryPassword,
    })
  } catch (error) {
    emailDeliveryFailed = true
    console.error('Teacher onboarding email could not be delivered.', { recipient: email, error })
  }
  return { ...insertedTeacher, emailDeliveryFailed }
}

export async function getAllClasses() {
  await checkAdminPermission('read', 'class')
  const schoolId = await getAdminSchoolId()
  return db.query.class_.findMany({ where: eq(class_.schoolId, schoolId) })
}

export async function processBulkPromotion(data: any) {
  return await promoteStudents(data.studentIds, data.targetClass, data.reason, data.adminComment)
}

export async function setFees(data: { class: string, department?: string, feeType: string, amount: string, dueDate?: string, warningDate?: string }) {
  await checkAdminPermission('create', 'payment')
  const schoolId = await getAdminSchoolId()
  const feeData = await validateFeeStructureInput(schoolId, data)

  const inserted = await db.insert(feeStructure).values({
    id: randomUUID(),
    schoolId,
    ...feeData,
    createdAt: new Date(),
    updatedAt: new Date(),
  }).returning()

  revalidatePath('/dashboard/admin/finance/fees/structure')
  return inserted[0]
}

async function validateFeeStructureInput(
  schoolId: string,
  data: { class: string, department?: string, feeType: string, amount: string, dueDate?: string, warningDate?: string },
) {
  const className = data.class.trim()
  const feeType = data.feeType.trim()
  const department = data.department?.trim() || null
  const amount = Number(data.amount)
  if (!className || className.length > 80) throw new Error('Choose a valid class.')
  if (!feeType || feeType.length > 100) throw new Error('Fee category must contain 1 to 100 characters.')
  if (department && department.length > 80) throw new Error('Department must be no more than 80 characters.')
  if (!Number.isFinite(amount) || amount <= 0 || amount > 9_999_999_999.99) {
    throw new Error('Enter a fee amount greater than zero and within the supported range.')
  }

  const schoolRecord = await db.query.school.findFirst({ where: eq(school.id, schoolId) })
  const registeredClasses = Array.isArray(schoolRecord?.registeredClasses)
    ? schoolRecord.registeredClasses.filter((value): value is string => typeof value === 'string')
    : []
  if (!registeredClasses.some((registeredClass) =>
    registeredClass.trim().toLocaleLowerCase() === className.toLocaleLowerCase()
  )) {
    throw new Error('The selected class is not registered for your school.')
  }

  const normalizeDate = (value?: string) => {
    if (!value) return null
    const parsedDate = new Date(`${value}T00:00:00.000Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== value) {
      throw new Error('Enter a valid fee due or warning date.')
    }
    return value
  }

  return {
    class: className,
    department,
    feeType,
    amount: amount.toFixed(2),
    dueDate: normalizeDate(data.dueDate),
    warningDate: normalizeDate(data.warningDate),
  }
}

export async function updateFeeStructureAction(
  id: string,
  data: { class: string, department?: string, feeType: string, amount: string, dueDate?: string, warningDate?: string },
) {
  await checkAdminPermission('update', 'payment')
  const schoolId = await getAdminSchoolId()
  const feeData = await validateFeeStructureInput(schoolId, data)
  const updated = await db.update(feeStructure)
    .set({ ...feeData, updatedAt: new Date() })
    .where(and(eq(feeStructure.id, id), eq(feeStructure.schoolId, schoolId)))
    .returning()
  if (!updated[0]) throw new Error('Fee structure not found in your school.')
  revalidatePath('/dashboard/admin/finance/fees/structure')
  return updated[0]
}

export async function getFeeStructureClassesAction() {
  await checkAdminPermission('read', 'class')
  const schoolId = await getAdminSchoolId()
  const schoolRecord = await db.query.school.findFirst({ where: eq(school.id, schoolId) })
  if (!schoolRecord) throw new Error('School identity context missing for fee configuration.')
  const registeredClasses = Array.isArray(schoolRecord.registeredClasses)
    ? schoolRecord.registeredClasses.filter((value): value is string => typeof value === 'string')
    : []
  if (registeredClasses.length) return [...new Set(registeredClasses)]
  const classes = await db.query.class_.findMany({ where: eq(class_.schoolId, schoolId) })
  return [...new Set(classes.map((record) => record.name))]
}

export async function getFeeStructuresAction() {
  await checkAdminPermission('read', 'payment')
  const schoolId = await getAdminSchoolId()
  return db.query.feeStructure.findMany({
    where: eq(feeStructure.schoolId, schoolId),
    orderBy: (f, { desc }) => [desc(f.createdAt)]
  })
}

export async function deleteFeeStructureAction(id: string) {
  await checkAdminPermission('update', 'payment')
  const schoolId = await getAdminSchoolId()

  await db.delete(feeStructure).where(and(eq(feeStructure.id, id), eq(feeStructure.schoolId, schoolId)))
  revalidatePath('/dashboard/admin/finance/fees/structure')
  return { success: true }
}

export async function getAcademicSessions() {
  return db.query.academicSession.findMany()
}

export async function getTerms() {
  return db.query.term.findMany()
}

export async function createSchoolAdmin(data: { name: string; email: string; phone?: string; adminLevel?: string }) {
  const session = await auth.getSession()
  if (!session?.user || (
    session.user.role !== 'SUPER_ADMIN' &&
    session.user.role !== 'ADMIN' &&
    !(session.user.role === 'SCHOOL_ADMIN' && session.user.adminLevel === 'PRIMARY_ADMIN')
  )) {
    throw new Error('Unauthorized: Primary Administrator permissions required.')
  }

  const schoolId = await getAdminSchoolId()
  const adminEmail = data.email.trim().toLowerCase()
  if (!adminEmail.includes('@')) throw new Error('Enter a valid administrator email address.')
  if (await db.query.user.findFirst({ where: eq(userTable.email, adminEmail) })) {
    throw new Error('An account already exists for this email address.')
  }
  const adminLevel = data.adminLevel || 'VICE_PRINCIPAL_ACADEMICS'
  if (!['VICE_PRINCIPAL_ACADEMICS', 'VICE_PRINCIPAL_ADMIN', 'HOD_SCIENCE', 'HOD_ARTS', 'HOD_COMMERCIAL'].includes(adminLevel)) {
    throw new Error('Choose a valid school administrator level.')
  }
  let userId: string = randomUUID()
  const temporaryPassword = generateTemporaryPassword()

  const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
  if (!secretKey) throw new Error('School administrator account provisioning is unavailable because Supabase authentication is not configured.')
  const { createClient: createSupabaseAdminClient } = await import('@supabase/supabase-js')
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://dummy.supabase.co'
  const adminClient = createSupabaseAdminClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const authRes = await adminClient.auth.admin.createUser({
    id: userId,
    email: adminEmail,
    password: temporaryPassword,
    email_confirm: true,
    user_metadata: {
      full_name: data.name,
      role: 'SCHOOL_ADMIN',
      admin_level: adminLevel,
      school_id: schoolId,
      must_change_password: true,
    },
    app_metadata: { must_change_password: true },
  })

  if (authRes.error || !authRes.data?.user?.id) {
    throw new Error(`Failed to create school admin account in Supabase Auth: ${authRes.error?.message || 'Unknown error'}`)
  }
  userId = authRes.data.user.id

  try {
    await db.transaction(async (tx) => {
    await tx.insert(userTable).values({
      id: userId,
      email: adminEmail,
      name: data.name,
      schoolId: schoolId,
      adminLevel: adminLevel,
      mustChangePassword: true,
      lastIdentityId: schoolId,
      lastIdentityAt: new Date(),
    }).onConflictDoNothing()

    await tx.insert(userRole).values({
      id: randomUUID(),
      userId: userId,
      role: 'SCHOOL_ADMIN',
    }).onConflictDoNothing()

    await tx.insert(schoolAdminRoles).values({
      id: randomUUID(),
      schoolId: schoolId,
      userId: userId,
      level: adminLevel,
      isActive: true,
    }).onConflictDoUpdate({
      target: [schoolAdminRoles.schoolId, schoolAdminRoles.userId],
      set: { level: adminLevel, isActive: true },
    })
    })
  } catch (error) {
    await adminClient.auth.admin.deleteUser(userId)
    throw error
  }

  const schoolRecord = await db.query.school.findFirst({ where: eq(school.id, schoolId) })
  let emailDeliveryFailed = false
  try {
    await sendSchoolAccountEmail({
      to: adminEmail,
      name: data.name,
      role: adminLevel.replaceAll('_', ' '),
      schoolName: schoolRecord?.name || 'your school',
      schoolLogoUrl: schoolRecord?.logoUrl,
      temporaryPassword,
    })
  } catch (error) {
    emailDeliveryFailed = true
    console.error('School co-administrator onboarding email could not be delivered.', { recipient: adminEmail, error })
  }

  revalidatePath('/dashboard/admin/users/admins/list')
  return { success: true, userId, email: adminEmail, adminLevel, emailDeliveryFailed }
}

export async function promoteTeacherAction(data: {
  teacherId: string
  newType?: 'FULL_TIME' | 'PART_TIME'
  isClassTeacher?: boolean
  adminLevel?: 'PRIMARY_ADMIN' | 'VICE_PRINCIPAL_ACADEMICS' | 'VICE_PRINCIPAL_ADMIN' | 'HOD_SCIENCE' | 'HOD_ARTS' | 'HOD_COMMERCIAL' | 'NONE'
}) {
  const session = await auth.getSession()
  if (!session?.user || (session.user.role !== 'ADMIN' && session.user.role !== 'SCHOOL_ADMIN' && session.user.role !== 'SUPER_ADMIN')) {
    throw new Error('Unauthorized: School Admin permissions required.')
  }

  if (
    session.user.role === 'SCHOOL_ADMIN' &&
    !canSchoolAdminAccess(session.user.adminLevel, 'update', 'teacher', 'teacher promotion')
  ) {
    throw new Error('HODs cannot promote teachers or change school administrator levels.')
  }

  const schoolId = await getAdminSchoolId()

  const teacherRecord = await db.query.teacher.findFirst({
    where: and(eq(teacher.id, data.teacherId), eq(teacher.schoolId, schoolId))
  })

  if (!teacherRecord) throw new Error('Teacher record not found in current school tenant.')

  return await db.transaction(async (tx) => {
    await tx.update(teacher)
      .set({
        type: data.newType || teacherRecord.type,
        isClassTeacher: data.isClassTeacher !== undefined ? data.isClassTeacher : teacherRecord.isClassTeacher,
        updatedAt: new Date()
      })
      .where(and(eq(teacher.id, data.teacherId), eq(teacher.schoolId, schoolId)))

    if (data.adminLevel && data.adminLevel !== 'NONE' && teacherRecord.userId) {
      const existingRole = await tx.query.userRole.findFirst({
        where: eq(userRole.userId, teacherRecord.userId)
      })

      if (existingRole) {
        await tx.update(userRole)
          .set({ role: 'SCHOOL_ADMIN' })
          .where(eq(userRole.userId, teacherRecord.userId))
      } else {
        await tx.insert(userRole).values({
          id: randomUUID(),
          userId: teacherRecord.userId,
          role: 'SCHOOL_ADMIN'
        })
      }

      await tx.insert(schoolAdminRoles).values({
        id: randomUUID(),
        schoolId: schoolId,
        userId: teacherRecord.userId,
        level: data.adminLevel,
        isActive: true
      }).onConflictDoUpdate({
        target: [schoolAdminRoles.schoolId, schoolAdminRoles.userId],
        set: { level: data.adminLevel, isActive: true }
      })
    }

    revalidatePath('/dashboard/admin/users/teachers/list')
    revalidatePath('/dashboard/admin/users/teachers')
    return { success: true }
  })
}

export async function getSchoolAdmins() {
  const session = await auth.getSession()
  if (!session?.user) return []

  const schoolId = await getAdminSchoolId()

  const usersInSchool = await db.query.user.findMany({
    where: eq(userTable.schoolId, schoolId),
    with: {
      userRole: true,
    },
    orderBy: (u, { desc }) => [desc(u.createdAt)],
  })

  return usersInSchool.filter(u => u.userRole?.role === 'ADMIN' || u.userRole?.role === 'SCHOOL_ADMIN' || u.userRole?.role === 'SUPER_ADMIN')
}
