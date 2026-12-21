'use server'

import { createClient } from '@/utils/supabase/server'
import { getSiteUrl, getSupabaseSecretKey, getSupabaseUrl, isSupabaseConfigured } from '@/utils/supabase/config'
import { cookies, headers } from 'next/headers'
import { db } from '@/lib/db'
import { user as userTable, userRole, parent, teacher, student, school, schoolAdminRoles } from '@/lib/db/schema'
import { eq, and, or, isNull } from 'drizzle-orm'
import { randomUUID } from 'crypto'
import { generateAdmissionNumber, generateStaffId } from '@/lib/id'
import { createClient as createSupabaseAdminClient, type User as SupabaseUser } from '@supabase/supabase-js'
import { withCircuitBreaker } from '@/lib/resilience'
import { isSuperAdminEmail } from '@/lib/auth/super-admin'
import { rateLimit } from '@/lib/rate-limit'
import { getTrustedClientIp } from '@/lib/auth/trusted-client-ip'
import {
  addPendingMemberReferral,
  completeMemberReferralInTransaction,
  getMemberReferralCodeId,
} from '@/lib/referrals'
import {
  canLinkWard,
  isValidEmail,
  normalizeEmail,
  portalRoleMatches,
  validateRegistrationPassword,
} from '@/lib/auth/portal-role-policy'
import { formatFullName } from '@/lib/user/name'
import { clearFailedLogins, getAccountLockout, lockoutMessage, recordFailedLogin } from '@/lib/auth/account-lockout'

type AuthRole = 'STUDENT' | 'TEACHER' | 'PARENT' | 'ADMIN'

async function getRequestIp(): Promise<string | null> {
  try {
    const headerStore = await headers()
    return getTrustedClientIp(headerStore)
  } catch {
    return null
  }
}

async function guardRegistration(scope: string, email: string) {
  const ip = await getRequestIp()
  const ipLimit = ip ? rateLimit(`register:${scope}:ip:${ip}`, 8, 15 * 60) : null
  if (ipLimit && !ipLimit.allowed) {
    return 'Too many registration attempts. Please wait a few minutes and try again.'
  }
  const emailLimit = rateLimit(`register:${scope}:email:${email}`, 3, 60 * 60)
  if (!emailLimit.allowed) {
    return 'Too many registration attempts for this email address. Please try again later.'
  }
  return null
}

async function guardLogin(scope: string, identifier: string) {
  const ip = await getRequestIp()
  const identityLimit = rateLimit(`login:${scope}:id:${identifier.toLowerCase()}`, 10, 5 * 60)
  if (!identityLimit.allowed) {
    return 'Too many sign-in attempts. Please wait and try again.'
  }
  const ipLimit = ip ? rateLimit(`login:${scope}:ip:${ip}`, 40, 5 * 60) : null
  if (ipLimit && !ipLimit.allowed) {
    return 'Too many sign-in attempts from this network. Please wait and try again.'
  }
  return null
}

function authAdminClient() {
  const secretKey = getSupabaseSecretKey()
  if (!secretKey) return null

  return createSupabaseAdminClient(getSupabaseUrl(), secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

function isDuplicateSignup(user: SupabaseUser | null, error?: { message?: string } | null) {
  const message = error?.message?.toLowerCase() || ''
  return (
    message.includes('already registered') ||
    message.includes('already exists') ||
    (Array.isArray(user?.identities) && user.identities.length === 0)
  )
}

async function provisionAuthUser(params: {
  email: string
  password: string
  role: AuthRole
  fullName: string
  metadata?: Record<string, unknown>
}) {
  if (!isSupabaseConfigured()) {
    return { error: 'Supabase authentication is not configured. Registration is unavailable until it is configured.' }
  }

  const email = normalizeEmail(params.email)
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)
  const metadata = {
    ...params.metadata,
    full_name: params.fullName,
    role: params.role,
  }

  const adminClient = authAdminClient()
  if (adminClient) {
    try {
      const createResult = await withCircuitBreaker('supabase-auth-admin', () =>
        adminClient.auth.admin.createUser({
          email,
          password: params.password,
          email_confirm: true,
          user_metadata: metadata,
        }),
      )

      if (!createResult.error && createResult.data.user) {
        return { userId: createResult.data.user.id, email, created: true }
      }

      if (!isDuplicateSignup(null, createResult.error)) {
        return { error: createResult.error?.message || 'Could not create the Supabase account. Please try again.' }
      }

      // Never reset the password of an existing account from a public
      // registration request. That would allow anyone who knows an email to
      // take over the account.
      return { error: 'An account with this email already exists. Please sign in instead.' }
    } catch (error: any) {
      return { error: error?.message || 'Supabase authentication is temporarily unavailable.' }
    }
  }

  let signUpResult
  try {
    signUpResult = await withCircuitBreaker('supabase-auth', () =>
      supabase.auth.signUp({
        email,
        password: params.password,
        options: {
          data: metadata,
          emailRedirectTo: `${getSiteUrl()}/auth/callback`,
        },
      }),
    )
  } catch (error: any) {
    return { error: error?.message || 'Supabase authentication is temporarily unavailable.' }
  }

  if (!signUpResult.error && signUpResult.data.user && !isDuplicateSignup(signUpResult.data.user)) {
    return { userId: signUpResult.data.user.id, email, created: true }
  }

  if (!isDuplicateSignup(signUpResult.data.user, signUpResult.error)) {
    return { error: signUpResult.error?.message || 'Could not create the Supabase account. Please try again.' }
  }

  // Do not attempt to sign in (or reset the password) here. Registration is not
  // proof of ownership of an existing account.
  return { error: 'An account with this email already exists. Please sign in instead.' }
}

async function deleteAuthUserIfCreated(userId: string | null, created: boolean) {
  if (!userId || !created) return

  try {
    await authAdminClient()?.auth.admin.deleteUser(userId)
  } catch (error) {
    console.warn('Could not clean up Supabase Auth user after local DB failure.', error)
  }
}

/** Public catalogue used by session registration; names are persisted in student.subjectsdone. */
export async function getRegistrationSubjects() {
  return db.query.subject.findMany({ orderBy: (subject, { asc }) => [asc(subject.name)] })
}

export async function checkStudentPasswordRequirement(admissionNumber: string) {
  return { requiresPassword: true }
}

export async function activateStudent(data: any) {
  return { error: 'Student activation requires verified school registration and a password. Use the Student / Pupil registration form.' }
}

export async function registerParentTeacher(data: any) {
  return registerTeacher(data)
}

export async function registerStudent(data: any) {
  if (!data || typeof data !== 'object') return { error: 'Invalid registration details.' }
  const {
    firstName,
    middleName,
    lastName,
    email,
    phoneNumber,
    class: studentClass,
    dateOfBirth,
    dateOfResumption,
    subjectsDone,
    profileImage,
    password,
    schoolCode,
    referralCode,
  } = data
  const emailAddress = normalizeEmail(email)

  if (!isValidEmail(emailAddress)) return { error: 'Enter a valid email address.' }
  if (!String(firstName ?? '').trim() || !String(lastName ?? '').trim()) {
    return { error: 'First name and last name are required.' }
  }
  const normalizedPhoneNumber = String(phoneNumber ?? '').trim()
  if (!/^\+?[0-9]{10,15}$/.test(normalizedPhoneNumber)) {
    return { error: 'Enter a valid phone number.' }
  }
  if (!String(studentClass ?? '').trim()) return { error: 'Select a class.' }
  const passwordError = validateRegistrationPassword(password)
  if (passwordError) return { error: passwordError }
  const guardError = await guardRegistration('student', emailAddress)
  if (guardError) return { error: guardError }

  if (!schoolCode?.trim()) {
    return { error: 'School Registration Code is required.' }
  }

  let schoolId: string | null = null
  let schoolName: string | null = null
  if (schoolCode) {
    const schoolRec = await db.query.school.findFirst({
      where: eq(school.code, schoolCode.trim().toUpperCase())
    })
    if (!schoolRec) {
      return { error: 'Invalid School Registration Code.' }
    }
    schoolId = schoolRec.id
    schoolName = schoolRec.name
  }
  const referralCodeId = schoolId
    ? await getMemberReferralCodeId(referralCode, schoolId)
    : null

  const existingUser = await db.query.user.findFirst({
    where: eq(userTable.email, emailAddress)
  })

  if (existingUser) {
    return { error: 'An account with this email is already registered. Please sign in instead.' }
  }

  const admissionNumber = generateAdmissionNumber(studentClass, schoolName || schoolCode)

  const selectedSubjects = Array.isArray(subjectsDone) ? subjectsDone.map((item: unknown) => String(item).trim()).filter(Boolean) : []
  if (!selectedSubjects.length) return { error: 'Select at least one subject.' }
  if (selectedSubjects.some(item => item.length > 100)) return { error: 'Subject names must be 100 characters or fewer.' }

  const authUser = await provisionAuthUser({
    email: emailAddress,
    password,
    role: 'STUDENT',
    fullName: formatFullName({ firstName, middleName, lastName }),
    metadata: { admission_number: admissionNumber, school_id: schoolId },
  })
  if (authUser.error || !authUser.userId) return { error: authUser.error || 'Could not create the Supabase account. Please try again.' }

  const userId = authUser.userId
  const createdStudentId = randomUUID()

  try {
    await db.transaction(async (tx) => {
      const existingDbUser = await tx.query.user.findFirst({ where: eq(userTable.email, emailAddress) })
      let finalUserId = userId

      if (existingDbUser) {
        finalUserId = existingDbUser.id
        await tx.update(userTable).set({
          name: formatFullName({ firstName, middleName, lastName }),
          image: profileImage || existingDbUser.image,
          schoolId: schoolId || existingDbUser.schoolId,
          gender: data.gender || existingDbUser.gender || 'Male',
          lastIdentityId: createdStudentId,
          lastIdentityAt: new Date(),
          updatedAt: new Date()
        }).where(eq(userTable.id, finalUserId))
      } else {
        await tx.insert(userTable).values({
          id: userId,
          email: emailAddress,
          name: formatFullName({ firstName, middleName, lastName }),
          image: profileImage || null,
          schoolId,
          gender: data.gender || 'Male',
          lastIdentityId: createdStudentId,
          lastIdentityAt: new Date(),
        }).onConflictDoNothing()
      }

      await tx.insert(userRole).values({
        id: randomUUID(),
        userId: finalUserId,
        role: 'STUDENT',
      }).onConflictDoNothing()

      await tx.insert(student).values({
        id: createdStudentId,
        userId: finalUserId,
        schoolId,
        firstName,
        middleName: middleName || null,
        lastName,
        phoneNumber: normalizedPhoneNumber,
        gender: data.gender || 'Male',
        class: studentClass,
        department: data.department || null,
        admissionNumber,
        dateOfBirth: dateOfBirth ? dateOfBirth : null,
        dateOfResumption: dateOfResumption ? dateOfResumption : null,
        subjectsDone: selectedSubjects,
        profileImage: profileImage || null,
        facialVerificationVideo: data.facialVerificationVideo || null,
        registrationStatus: 'PENDING_PAYMENT',
      })
      await addPendingMemberReferral(tx, {
        codeId: referralCodeId,
        userId: finalUserId,
        email: emailAddress,
        schoolId: schoolId!,
      })
    })

    return { success: true, admissionNumber, studentId: createdStudentId }
  } catch (dbError: any) {
    console.error('DB Error during student registration:', dbError)
    await deleteAuthUserIfCreated(userId, authUser.created === true)
    const rawMsg = dbError?.message || ''
    const friendlyMsg = rawMsg.includes('unique') || rawMsg.includes('duplicate')
      ? 'A student with this admission number or details is already registered.'
      : 'Student registration failed. Please check your details and try again.'
    return { error: friendlyMsg }
  }
}

export async function registerParent(data: any) {
  if (!data || typeof data !== 'object') return { error: 'Invalid registration details.' }
  const { firstName, lastName, email, phone, occupation, profileImage, password, schoolCode, referralCode } = data
  const emailAddress = normalizeEmail(email)
  const rawWards = Array.isArray(data.wardAdmissionNumbers)
    ? data.wardAdmissionNumbers
    : data.wardAdmissionNumber
    ? [data.wardAdmissionNumber]
    : []
  const wardsList: string[] = [...new Set<string>(
    rawWards
      .map((value: unknown): string => String(value).trim().toUpperCase())
      .filter(Boolean),
  )]

  if (!isValidEmail(emailAddress)) return { error: 'Enter a valid email address.' }
  if (!String(firstName ?? '').trim() || !String(lastName ?? '').trim()) {
    return { error: 'First name and last name are required.' }
  }
  const passwordError = validateRegistrationPassword(password)
  if (passwordError) return { error: passwordError }
  const guardError = await guardRegistration('parent', emailAddress)
  if (guardError) return { error: guardError }

  if (!schoolCode?.trim()) {
    return { error: 'A valid school registration code is required to link a ward.' }
  }
  if (!wardsList.length) {
    return { error: 'At least one ward admission number is required.' }
  }
  if (wardsList.length > 5) {
    return { error: 'A parent account can be linked to a maximum of 5 children.' }
  }
  if (wardsList.some((ward) => !/^[A-Z0-9-]{4,40}$/.test(ward))) {
    return { error: 'Enter valid admission numbers.' }
  }

  let schoolId: string | null = null
  if (schoolCode) {
    const schoolRec = await db.query.school.findFirst({
      where: eq(school.code, schoolCode.trim().toUpperCase())
    })
    if (!schoolRec) {
      return { error: 'Invalid School Registration Code.' }
    }
    if (!schoolRec.allowParents) {
      return { error: 'Parent registration is disabled by this school administration.' }
    }
    schoolId = schoolRec.id
  }
  const referralCodeId = schoolId
    ? await getMemberReferralCodeId(referralCode, schoolId)
    : null

  const existingUser = await db.query.user.findFirst({
    where: eq(userTable.email, emailAddress)
  })

  if (existingUser) {
    return { error: 'An account with this email is already registered. Please sign in instead.' }
  }

  const authUser = await provisionAuthUser({
    email: emailAddress,
    password,
    role: 'PARENT',
    fullName: formatFullName({ firstName, lastName }),
    metadata: { school_id: schoolId }
  })
  if (authUser.error || !authUser.userId) return { error: authUser.error || 'Could not create the Supabase account. Please try again.' }

  const userId = authUser.userId

  try {
    await db.transaction(async (tx) => {
      const existingDbUser = await tx.query.user.findFirst({ where: eq(userTable.email, emailAddress) })
      let finalUserId = userId

      const parentId = randomUUID()

      if (existingDbUser) {
        finalUserId = existingDbUser.id
        await tx.update(userTable).set({
          name: formatFullName({ firstName, lastName }),
          image: profileImage || existingDbUser.image,
          schoolId: schoolId || existingDbUser.schoolId,
          gender: data.gender || existingDbUser.gender || 'Male',
          lastIdentityId: parentId,
          lastIdentityAt: new Date(),
          updatedAt: new Date()
        }).where(eq(userTable.id, finalUserId))
      } else {
        await tx.insert(userTable).values({
          id: userId,
          email: emailAddress,
          name: formatFullName({ firstName, lastName }),
          image: profileImage || null,
          schoolId,
          gender: data.gender || 'Male',
          lastIdentityId: parentId,
          lastIdentityAt: new Date(),
        }).onConflictDoNothing()
      }

      await tx.insert(userRole).values({
        id: randomUUID(),
        userId: finalUserId,
        role: 'PARENT',
      }).onConflictDoNothing()

      await tx.insert(parent).values({
        id: parentId,
        userId: finalUserId,
        schoolId,
        firstName,
        lastName,
        gender: data.gender || 'Male',
        phoneNumber: phone,
        occupation: occupation || null,
        profileImage: profileImage || null,
        facialVerificationVideo: data.facialVerificationVideo || null,
      })

      for (const wardNum of wardsList) {
        const normalizedWardNum = String(wardNum)
        const ward = await tx.query.student.findFirst({
          where: and(
            eq(student.admissionNumber, normalizedWardNum),
            eq(student.schoolId, schoolId!)
          )
        })
        if (!ward || ward.parentId) {
          throw new Error('Ward could not be linked. Verify that the admission number belongs to this school and is not already linked.')
        }

        const [linkedWard] = await tx.update(student)
          .set({ parentId })
          .where(and(eq(student.id, ward.id), eq(student.schoolId, schoolId!), isNull(student.parentId)))
          .returning({ id: student.id })
        if (!linkedWard) {
          throw new Error('Ward could not be linked. Verify that the admission number belongs to this school and is not already linked.')
        }
      }
      await addPendingMemberReferral(tx, {
        codeId: referralCodeId,
        userId: finalUserId,
        email: emailAddress,
        schoolId: schoolId!,
      })
      await completeMemberReferralInTransaction(tx, finalUserId)
    })

    return { success: true }
  } catch (dbError: any) {
    console.error('DB Error during parent registration:', dbError)
    await deleteAuthUserIfCreated(userId, authUser.created === true)
    const rawMsg = dbError?.message || ''
    const friendlyMsg = rawMsg.includes('unique') || rawMsg.includes('duplicate')
      ? 'An account with these profile details already exists.'
      : 'Parent registration failed. Please check your details and try again.'
    return { error: friendlyMsg }
  }
}

export async function registerTeacher(data: any) {
  if (!data || typeof data !== 'object') return { error: 'Invalid registration details.' }
  const { firstName, lastName, email, phone, phoneNumber, profileImage, password, schoolCode, isAlsoParent, wardAdmissionNumber, referralCode } = data
  const emailAddress = normalizeEmail(email)
  const teacherPhone = phoneNumber || phone || null

  if (!isValidEmail(emailAddress)) return { error: 'Enter a valid email address.' }
  if (!String(firstName ?? '').trim() || !String(lastName ?? '').trim()) {
    return { error: 'First name and last name are required.' }
  }
  const passwordError = validateRegistrationPassword(password)
  if (passwordError) return { error: passwordError }
  const guardError = await guardRegistration('teacher', emailAddress)
  if (guardError) return { error: guardError }

  if (!schoolCode?.trim()) {
    return { error: 'School Registration Code is required.' }
  }

  let schoolId: string | null = null
  let schoolName: string | null = null
  let schoolAllowsParents = true
  if (schoolCode) {
    const schoolRec = await db.query.school.findFirst({
      where: eq(school.code, schoolCode.trim().toUpperCase())
    })
    if (!schoolRec) {
      return { error: 'Invalid School Registration Code.' }
    }
    schoolId = schoolRec.id
    schoolName = schoolRec.name
    schoolAllowsParents = schoolRec.allowParents
  }
  const referralCodeId = schoolId
    ? await getMemberReferralCodeId(referralCode, schoolId)
    : null

  const existingUser = await db.query.user.findFirst({
    where: eq(userTable.email, emailAddress)
  })

  if (existingUser) {
    return { error: 'An account with this email is already registered. Please sign in instead.' }
  }

  const staffCode = generateStaffId(schoolName || schoolCode)

  const authUser = await provisionAuthUser({
    email: emailAddress,
    password,
    role: 'TEACHER',
    fullName: formatFullName({ firstName, lastName }),
    metadata: { staff_code: staffCode, school_id: schoolId },
  })
  if (authUser.error || !authUser.userId) return { error: authUser.error || 'Could not create the Supabase account. Please try again.' }

  const userId = authUser.userId

  try {
    await db.transaction(async (tx) => {
      const existingDbUser = await tx.query.user.findFirst({ where: eq(userTable.email, emailAddress) })
      let finalUserId = userId

      const teacherId = randomUUID()

      if (existingDbUser) {
        finalUserId = existingDbUser.id
        await tx.update(userTable).set({
          name: formatFullName({ firstName, lastName }),
          image: profileImage || existingDbUser.image,
          schoolId: schoolId || existingDbUser.schoolId,
          gender: data.gender || existingDbUser.gender || 'Male',
          lastIdentityId: teacherId,
          lastIdentityAt: new Date(),
          updatedAt: new Date()
        }).where(eq(userTable.id, finalUserId))
      } else {
        await tx.insert(userTable).values({
          id: userId,
          email: emailAddress,
          name: formatFullName({ firstName, lastName }),
          image: profileImage || null,
          schoolId,
          gender: data.gender || 'Male',
          lastIdentityId: teacherId,
          lastIdentityAt: new Date(),
        }).onConflictDoNothing()
      }

      await tx.insert(userRole).values({
        id: randomUUID(),
        userId: finalUserId,
        role: 'TEACHER',
      }).onConflictDoNothing()

      await tx.insert(teacher).values({
        id: randomUUID(),
        userId: finalUserId,
        schoolId,
        staffCode,
        firstName,
        lastName,
        phoneNumber: teacherPhone,
        gender: data.gender || 'Male',
        type: data.type || 'FULL_TIME',
        isPartTime: data.type === 'PART_TIME',
        handlingClasses: Array.isArray(data.handlingClasses) ? data.handlingClasses : [],
        teachingSubjects: Array.isArray(data.teachingSubjects) ? data.teachingSubjects : [],
        presentDays: Array.isArray(data.presentDays) ? data.presentDays : [],
        profileImage: profileImage || null,
        facialVerificationVideo: data.facialVerificationVideo || null,
      })

      // If teacher indicated they are also a Parent, seamlessly create Parent profile and link ward
      if (isAlsoParent && schoolAllowsParents && schoolId) {
        const parentId = randomUUID()
        await tx.insert(userRole).values({
          id: randomUUID(),
          userId: finalUserId,
          role: 'PARENT',
        }).onConflictDoNothing()

        await tx.insert(parent).values({
          id: parentId,
          userId: finalUserId,
          schoolId,
          firstName,
          lastName,
          gender: data.gender || 'Male',
          phoneNumber: teacherPhone,
          profileImage: profileImage || null,
        }).onConflictDoNothing()

        if (wardAdmissionNumber) {
          const normalizedWard = String(wardAdmissionNumber).trim().toUpperCase()
          if (/^[A-Z0-9-]{4,40}$/.test(normalizedWard)) {
            const ward = await tx.query.student.findFirst({
              where: and(
                eq(student.admissionNumber, normalizedWard),
                eq(student.schoolId, schoolId),
                isNull(student.parentId),
              ),
            })
            if (ward && canLinkWard({
              wardSchoolId: ward.schoolId,
              actorSchoolId: schoolId,
              wardParentId: ward.parentId,
            })) {
              await tx.update(student)
                .set({ parentId })
                .where(and(eq(student.id, ward.id), eq(student.schoolId, schoolId), isNull(student.parentId)))
            }
          }
        }
      }
      await addPendingMemberReferral(tx, {
        codeId: referralCodeId,
        userId: finalUserId,
        email: emailAddress,
        schoolId: schoolId!,
      })
      await completeMemberReferralInTransaction(tx, finalUserId)
    })

    return { success: true, staffCode }
  } catch (dbError: any) {
    console.error('DB Error during teacher registration:', dbError)
    await deleteAuthUserIfCreated(userId, authUser.created === true)
    const rawMsg = dbError?.message || ''
    const friendlyMsg = rawMsg.includes('unique') || rawMsg.includes('duplicate')
      ? 'A staff member with these profile details is already registered.'
      : 'Teacher registration failed. Please check your details and try again.'
    return { error: friendlyMsg }
  }
}

export async function loginStudent(data: any) {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)
  const admissionNumber = String(data?.admissionNumber ?? '').toUpperCase().trim()
  const userPassword = data?.password

  if (!admissionNumber || !/^[A-Z0-9-]{4,40}$/.test(admissionNumber)) {
    return { error: 'Invalid admission number or password.' }
  }
  if (typeof userPassword !== 'string' || !userPassword || userPassword.length > 256) {
    return { error: 'Password is required for this account.' }
  }
  const guardError = await guardLogin('student', admissionNumber)
  if (guardError) return { error: guardError }

  const existingStudent = await db.query.student.findFirst({
    where: eq(student.admissionNumber, admissionNumber)
  })

  // Never create or reset a password here. An admission number is public
  // information and must not be sufficient to claim an account.
  if (!existingStudent?.userId) {
    return { error: 'Invalid admission number or password. Contact the school administration if you need help accessing your account.' }
  }

  const userRecord = await db.query.user.findFirst({
    where: eq(userTable.id, existingStudent.userId),
  })
  if (!userRecord?.email) {
    return { error: 'Invalid admission number or password. Contact the school administration if you need help accessing your account.' }
  }

  const lockedUntil = await getAccountLockout(userRecord.email)
  if (lockedUntil) return { error: lockoutMessage(lockedUntil) }

  const { error: authError } = await supabase.auth.signInWithPassword({
    email: userRecord.email,
    password: userPassword,
  })

  if (authError) {
    const newLock = await recordFailedLogin(userRecord.email)
    if (newLock) return { error: lockoutMessage(newLock) }
    return { error: 'Invalid admission number or password.' }
  }

  await clearFailedLogins(userRecord.email)

  return { success: true }
}

export async function loginRole(data: {
  identifier: string
  password: string
  role: Exclude<AuthRole, 'STUDENT'> | 'SCHOOL_ADMIN' | 'SUPER_ADMIN'
  adminLevel?: string
}) {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)
  const selectedRole = String(data?.role ?? '').trim().toUpperCase()
  const identifier = String(data?.identifier ?? '').trim()
  const password = data?.password

  if (!identifier || typeof password !== 'string' || !password || password.length > 256) {
    return { error: 'Email or staff ID and password are required.' }
  }
  if (!['TEACHER', 'PARENT', 'ADMIN', 'SCHOOL_ADMIN', 'SUPER_ADMIN'].includes(selectedRole)) {
    return { error: 'Choose a valid sign-in portal.' }
  }
  const guardError = await guardLogin('role', identifier)
  if (guardError) return { error: guardError }

  let email = normalizeEmail(identifier)

  if (!email.includes('@')) {
    const teacherProfile = await db.query.teacher.findFirst({
      where: eq(teacher.staffCode, identifier.toUpperCase()),
      with: { user: true },
    })
    if (teacherProfile?.user?.email) {
      email = normalizeEmail(teacherProfile.user.email)
    }
  }

  if (!isValidEmail(email)) {
    return { error: 'Invalid credentials or account not found.' }
  }

  if (selectedRole === 'SUPER_ADMIN' && !(await isSuperAdminEmail(email))) {
    return { error: 'Access denied: Only authorized Super Admin email can access this portal.' }
  }

  const lockedUntil = await getAccountLockout(email)
  if (lockedUntil) return { error: lockoutMessage(lockedUntil) }

  let signInResult
  try {
    signInResult = await withCircuitBreaker('supabase-auth', () =>
      supabase.auth.signInWithPassword({ email, password }),
    )
  } catch (error: any) {
    return { error: error?.message || 'Supabase authentication is temporarily unavailable.' }
  }

  if (signInResult.error) {
    const newLock = await recordFailedLogin(email)
    if (newLock) return { error: lockoutMessage(newLock) }
    return { error: 'Invalid credentials or account not found.' }
  }
  if (!signInResult.data.user) return { error: 'Sign-in failed. Please try again.' }

  await clearFailedLogins(email)

  const userId = signInResult.data.user.id

  // Synchronize the public user record, but never derive or grant a role from
  // client input. Roles are read from the database below.
  try {
    const existingLocalUser = await db.query.user.findFirst({
      where: or(eq(userTable.id, userId), eq(userTable.email, email)),
    })
    if (!existingLocalUser) {
      await db.insert(userTable).values({
        id: userId,
        email,
        name: signInResult.data.user.user_metadata?.full_name || 'User',
      }).onConflictDoNothing()
    }
  } catch (syncErr) {
    console.warn('[Auth] User sync warning on login:', syncErr)
  }

  const storedRoles = await db.query.userRole.findMany({
    where: eq(userRole.userId, userId),
    columns: { role: true },
  })
  const hasMatchingRole = storedRoles.some((record) => portalRoleMatches(selectedRole, record.role))

  if (!hasMatchingRole) {
    await supabase.auth.signOut()
    return { error: `This account is not authorized for the ${selectedRole.replaceAll('_', ' ').toLowerCase()} portal.` }
  }

  if (selectedRole === 'SUPER_ADMIN' && !(await isSuperAdminEmail(email))) {
    await supabase.auth.signOut()
    return { error: 'Access denied: This account is not an authorized Super Admin.' }
  }

  if (selectedRole === 'SCHOOL_ADMIN') {
    const activeAdminRole = await db.query.schoolAdminRoles.findFirst({
      where: and(eq(schoolAdminRoles.userId, userId), eq(schoolAdminRoles.isActive, true)),
      columns: { id: true },
    })
    if (!activeAdminRole) {
      await supabase.auth.signOut()
      return { error: 'Your school administrator access is not active yet.' }
    }
  }

  return { success: true }
}
