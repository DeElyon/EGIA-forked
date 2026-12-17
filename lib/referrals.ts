import 'server-only'

import { randomBytes, randomUUID } from 'node:crypto'
import { and, eq, sql, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db'
import { referralCode, referralReward, school, walletAccount, walletTransaction } from '@/lib/db/schema'

type ReferralWriteTransaction = Pick<typeof db, 'insert' | 'select'>
type ReferralRewardTransaction = Pick<typeof db, 'insert' | 'select' | 'update'>

export async function getOrCreateReferralCode(owner:
  | { type: 'SCHOOL'; schoolId: string }
  | { type: 'MEMBER'; userId: string; schoolId: string },
) {
  const ownerConditions = owner.type === 'SCHOOL'
    ? and(eq(referralCode.ownerType, 'SCHOOL'), eq(referralCode.schoolId, owner.schoolId))
    : and(
      eq(referralCode.ownerType, 'MEMBER'),
      eq(referralCode.userId, owner.userId),
      eq(referralCode.schoolId, owner.schoolId),
    )
  const [existing] = await db.select().from(referralCode).where(ownerConditions).limit(1)
  if (existing) return existing

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = `EL-${owner.type === 'SCHOOL' ? 'SCH' : 'MEM'}-${randomBytes(5).toString('hex').toUpperCase()}`
    await db.insert(referralCode).values({
      id: randomUUID(),
      code,
      ownerType: owner.type,
      schoolId: owner.schoolId,
      userId: owner.type === 'MEMBER' ? owner.userId : null,
    }).onConflictDoNothing()

    const [created] = await db.select().from(referralCode).where(ownerConditions).limit(1)
    if (created) return created
  }
  throw new Error('A referral code could not be created. Please try again.')
}

export async function getMemberReferralCodeId(code: string | undefined, schoolId: string, referredUserId?: string) {
  if (!code?.trim()) return null
  const [record] = await db.select().from(referralCode)
    .where(eq(referralCode.code, code.trim().toUpperCase())).limit(1)
  if (!record || record.ownerType !== 'MEMBER' || record.schoolId !== schoolId ||
    (referredUserId && record.userId === referredUserId)) {
    throw new Error('That referral code is not valid for this school.')
  }
  return record.id
}

export async function getSchoolReferralCodeId(code: string | undefined) {
  if (!code?.trim()) return null
  const [record] = await db.select().from(referralCode)
    .where(eq(referralCode.code, code.trim().toUpperCase())).limit(1)
  if (!record || record.ownerType !== 'SCHOOL') {
    throw new Error('That school referral code is not valid.')
  }
  return record.id
}

export async function addPendingMemberReferral(
  tx: ReferralWriteTransaction,
  input: { codeId: string | null; userId: string; email: string; schoolId: string },
) {
  if (!input.codeId) return
  const [code] = await tx.select({
    ownerType: referralCode.ownerType,
    userId: referralCode.userId,
  }).from(referralCode).where(eq(referralCode.id, input.codeId)).limit(1)
  if (!code || code.ownerType !== 'MEMBER' || !code.userId) {
    throw new Error('That referral code is no longer available.')
  }
  if (code.userId === input.userId) {
    throw new Error('You cannot use your own referral code.')
  }
  await tx.insert(referralReward).values({
    id: randomUUID(),
    referralCodeId: input.codeId,
    rewardType: 'MEMBER_REGISTRATION',
    referredUserId: input.userId,
    referredEmail: input.email,
    schoolId: input.schoolId,
    amount: '500.00',
    status: 'PENDING',
  }).onConflictDoNothing()
}

export async function addPendingSchoolReferral(input: {
  tx: ReferralWriteTransaction
  codeId: string | null
  schoolId: string
  email: string
}) {
  if (!input.codeId) return
  await input.tx.insert(referralReward).values({
    id: randomUUID(),
    referralCodeId: input.codeId,
    rewardType: 'SCHOOL_REGISTRATION',
    referredSchoolId: input.schoolId,
    referredEmail: input.email,
    amount: '10000.00',
    status: 'PENDING',
  }).onConflictDoNothing()
}

export async function completeMemberReferralInTransaction(tx: ReferralRewardTransaction, referredUserId: string) {
  const [reward] = await tx.update(referralReward).set({
    status: 'PAID',
    completedAt: new Date(),
  }).where(and(
    eq(referralReward.referredUserId, referredUserId),
    eq(referralReward.status, 'PENDING'),
  )).returning({
    id: referralReward.id,
    referralCodeId: referralReward.referralCodeId,
    amount: referralReward.amount,
    schoolId: referralReward.schoolId,
    rewardType: referralReward.rewardType,
    referredSchoolId: referralReward.referredSchoolId,
  })
  if (!reward) return false
  return creditReferralReward(tx, reward)
}

export async function completeSchoolReferral(schoolId: string) {
  return db.transaction(async (tx) => {
    const [reward] = await tx.update(referralReward).set({
      status: 'PAID',
      completedAt: new Date(),
    }).where(and(
      eq(referralReward.referredSchoolId, schoolId),
      eq(referralReward.status, 'PENDING'),
    )).returning({
      id: referralReward.id,
      referralCodeId: referralReward.referralCodeId,
      amount: referralReward.amount,
      schoolId: referralReward.schoolId,
      rewardType: referralReward.rewardType,
      referredSchoolId: referralReward.referredSchoolId,
    })
    if (!reward) return false
    return creditReferralReward(tx, reward)
  })
}

export async function completeMemberReferral(referredUserId: string) {
  return db.transaction((tx) => completeMemberReferralInTransaction(tx, referredUserId))
}

async function creditReferralReward(
  tx: ReferralRewardTransaction,
  reward: {
    id: string
    referralCodeId: string
    amount: string
    schoolId: string | null
    rewardType: string
    referredSchoolId: string | null
  },
) {
  const [code] = await tx.select({
    ownerType: referralCode.ownerType,
    schoolId: referralCode.schoolId,
    userId: referralCode.userId,
  }).from(referralCode).where(eq(referralCode.id, reward.referralCodeId)).limit(1)
  if (!code?.schoolId || !code.ownerType) throw new Error('Referral reward owner could not be found.')

  const schoolId = code.schoolId
  const ownerIsSchool = code.ownerType === 'SCHOOL'
  let conditions: SQL<unknown>
  if (ownerIsSchool) {
    conditions = and(eq(walletAccount.accountType, 'SCHOOL'), eq(walletAccount.schoolId, schoolId))!
  } else if (code.ownerType === 'MEMBER' && code.userId) {
    conditions = and(eq(walletAccount.accountType, 'USER'), eq(walletAccount.userId, code.userId))!
  } else {
    throw new Error('Referral reward owner could not be found.')
  }
  let [wallet] = await tx.select({ id: walletAccount.id }).from(walletAccount).where(conditions).limit(1)

  if (!wallet) {
    await tx.insert(walletAccount).values({
      id: randomUUID(),
      accountType: ownerIsSchool ? 'SCHOOL' : 'USER',
      userId: ownerIsSchool ? null : code.userId,
      schoolId,
    }).onConflictDoNothing()
    const [createdWallet] = await tx.select({ id: walletAccount.id }).from(walletAccount).where(conditions).limit(1)
    wallet = createdWallet
  }
  if (!wallet) throw new Error('Referral reward wallet could not be initialized.')

  const now = new Date()
  await tx.update(walletAccount).set({
    balance: sql`${walletAccount.balance} + ${reward.amount}`,
    updatedAt: now,
  }).where(eq(walletAccount.id, wallet.id))
  await tx.insert(walletTransaction).values({
    id: randomUUID(),
    reference: `REF-${reward.id}`,
    walletId: wallet.id,
    schoolId,
    userId: ownerIsSchool ? null : code.userId,
    type: 'REFERRAL_REWARD',
    status: 'SUCCESS',
    amount: reward.amount,
    metadata: {
      referralRewardId: reward.id,
      referredSchoolId: reward.referredSchoolId,
    },
    createdAt: now,
    updatedAt: now,
  }).onConflictDoNothing()
  return true
}

export async function getReferralOwnerSchoolCode(schoolId: string) {
  const [record] = await db.select({ code: school.code, name: school.name })
    .from(school).where(eq(school.id, schoolId)).limit(1)
  return record || null
}
