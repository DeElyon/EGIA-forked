import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { isSuperAdminEmail, isSuperAdminUser } from '@/lib/auth/super-admin'
import { getSchoolSubscriptionState } from '@/lib/auth/school-subscription'
import { db } from '@/lib/db'
import { parent, school, student, teacher, user, walletAccount } from '@/lib/db/schema'
import { formatFullName } from '@/lib/user/name'

export type WalletRole = 'TEACHER' | 'SCHOOL_ADMIN' | 'PARENT' | 'STUDENT' | 'SUPER_ADMIN'

export async function getWalletContext() {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Unauthorized')

  const role = session.user.role.toUpperCase()
  const isSuperAdmin = await isSuperAdminUser(session.user.id)
    || await isSuperAdminEmail(session.user.email)
  const normalizedRole: WalletRole | null = isSuperAdmin
    ? 'SUPER_ADMIN'
    : role === 'ADMIN' || role === 'SCHOOL_ADMIN'
    ? 'SCHOOL_ADMIN'
    : role === 'TEACHER' || role === 'PARENT' || role === 'STUDENT' || role === 'PUPIL' || role === 'SUPER_ADMIN'
      ? role === 'PUPIL' ? 'STUDENT' : role
      : null
  if (!normalizedRole) throw new Error('Wallet access is not available for this role.')

  const profile = await db.query.user.findFirst({
    where: eq(user.id, session.user.id),
    columns: { schoolId: true, email: true, name: true },
  })
  let schoolId = session.user.schoolId || profile?.schoolId || null
  let name = profile?.name || session.user.name || 'EL Learners user'
  let phone = ''

  if (normalizedRole === 'TEACHER') {
    const record = await db.query.teacher.findFirst({
      where: eq(teacher.userId, session.user.id),
      columns: { schoolId: true, firstName: true, lastName: true, phoneNumber: true },
    })
    schoolId = record?.schoolId || schoolId
    name = formatFullName({ firstName: record?.firstName, lastName: record?.lastName }) || name
    phone = record?.phoneNumber || ''
  } else if (normalizedRole === 'PARENT') {
    const record = await db.query.parent.findFirst({
      where: eq(parent.userId, session.user.id),
      columns: { schoolId: true, firstName: true, lastName: true, phoneNumber: true },
    })
    schoolId = record?.schoolId || schoolId
    name = formatFullName({ firstName: record?.firstName, lastName: record?.lastName }) || name
    phone = record?.phoneNumber || ''
  } else if (normalizedRole === 'STUDENT') {
    const record = await db.query.student.findFirst({
      where: eq(student.userId, session.user.id),
      columns: { schoolId: true, firstName: true, middleName: true, lastName: true, parentId: true },
    })
    schoolId = record?.schoolId || schoolId
    name = formatFullName({
      firstName: record?.firstName,
      middleName: record?.middleName,
      lastName: record?.lastName,
    }) || name
    if (record?.parentId) {
      const linkedParent = await db.query.parent.findFirst({
        where: eq(parent.id, record.parentId),
        columns: { phoneNumber: true },
      })
      phone = linkedParent?.phoneNumber || ''
    }
  } else if (normalizedRole === 'SCHOOL_ADMIN') {
    const record = schoolId
      ? await db.query.school.findFirst({
        where: eq(school.id, schoolId),
        columns: { adminName: true, adminPhone: true },
      })
      : null
    name = record?.adminName || name
    phone = record?.adminPhone || ''
  }

  // Super Admin personal wallets are platform-level: schoolId may be null.
  // All other roles require a school identity.
  if (normalizedRole !== 'SUPER_ADMIN' && !schoolId) {
    throw new Error('Your school identity is not available.')
  }
  if (normalizedRole !== 'SUPER_ADMIN') {
    const subscription = await getSchoolSubscriptionState(session.user.id)
    if (subscription?.locked) {
      throw new Error('School account is locked because its subscription is unpaid or overdue. Contact the Primary Administrator.')
    }
  }

  return {
    userId: session.user.id,
    email: profile?.email || session.user.email || '',
    role: normalizedRole,
    schoolId,
    name,
    phone,
  }
}

export async function getOrCreateWallet(context: Awaited<ReturnType<typeof getWalletContext>>) {
  // Super Admin gets a platform-level personal wallet (schoolId may be null).
  if (context.role === 'SUPER_ADMIN') {
    return getOrCreatePlatformWallet(context.userId)
  }

  if (!context.schoolId) {
    throw new Error('Your school identity is not available.')
  }

  return context.role === 'SCHOOL_ADMIN'
    ? getOrCreateSchoolWallet(context.schoolId)
    : getOrCreateUserWallet(context.userId, context.schoolId)
}

async function getOrCreatePlatformWallet(userId: string) {
  const conditions = and(eq(walletAccount.userId, userId), eq(walletAccount.accountType, 'USER'))
  let wallet = await db.query.walletAccount.findFirst({ where: conditions })
  if (wallet) return wallet

  await db.insert(walletAccount).values({
    id: randomUUID(),
    accountType: 'USER',
    userId,
    schoolId: null,
  }).onConflictDoNothing()

  wallet = await db.query.walletAccount.findFirst({ where: conditions })
  if (!wallet) throw new Error('Wallet could not be initialized.')
  return wallet
}

export async function getOrCreateSchoolWallet(schoolId: string) {
  const conditions = and(eq(walletAccount.schoolId, schoolId), eq(walletAccount.accountType, 'SCHOOL'))
  let wallet = await db.query.walletAccount.findFirst({ where: conditions })
  if (wallet) return wallet

  const schoolExists = await db.query.school.findFirst({
    where: eq(school.id, schoolId),
    columns: { id: true },
  })
  if (!schoolExists) throw new Error('The active school could not be found.')

  await db.insert(walletAccount).values({
    id: randomUUID(),
    accountType: 'SCHOOL',
    userId: null,
    schoolId,
  }).onConflictDoNothing()

  wallet = await db.query.walletAccount.findFirst({ where: conditions })
  if (!wallet) throw new Error('Wallet could not be initialized.')
  return wallet
}

export async function getOrCreateUserWallet(userId: string, schoolId: string) {
  const conditions = and(eq(walletAccount.userId, userId), eq(walletAccount.accountType, 'USER'))
  let wallet = await db.query.walletAccount.findFirst({ where: conditions })
  if (wallet) return wallet

  const schoolExists = await db.query.school.findFirst({
    where: eq(school.id, schoolId),
    columns: { id: true },
  })
  if (!schoolExists) throw new Error('The active school could not be found.')

  await db.insert(walletAccount).values({
    id: randomUUID(),
    accountType: 'USER',
    userId,
    schoolId,
  }).onConflictDoNothing()

  wallet = await db.query.walletAccount.findFirst({ where: conditions })
  if (!wallet) throw new Error('Wallet could not be initialized.')
  return wallet
}

export function getPaystackSecret() {
  const secret = process.env.PAYSTACK_SECRET_KEY
  if (!secret) throw new Error('Paystack pay-in services are not configured.')
  return secret
}

export function hasSameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  if (!origin) return false
  try {
    return new URL(origin).origin === new URL(request.url).origin
  } catch {
    return false
  }
}
