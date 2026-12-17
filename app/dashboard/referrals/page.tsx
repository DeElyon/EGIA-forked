import { redirect } from 'next/navigation'
import { and, desc, eq, sql } from 'drizzle-orm'
import DashboardLayout from '@/components/layout/dashboard-layout'
import { ReferralSharePanel } from '@/components/referrals/referral-share-panel'
import { requireDashboardRole } from '@/lib/auth/dashboard-access'
import { db } from '@/lib/db'
import { getOrCreateReferralCode } from '@/lib/referrals'
import { parent, referralReward, school, schoolAdminRoles, student, teacher, user } from '@/lib/db/schema'

export const dynamic = 'force-dynamic'

export default async function ReferralDashboardPage() {
  const actor = await requireDashboardRole(['ADMIN', 'SCHOOL_ADMIN', 'TEACHER', 'PARENT', 'STUDENT', 'PUPIL'])
  const role = actor.role.toUpperCase()
  const [userRecord] = await db.select({ schoolId: user.schoolId })
    .from(user).where(eq(user.id, actor.id)).limit(1)
  let schoolId = userRecord?.schoolId || actor.schoolId || null

  if (!schoolId && ['ADMIN', 'SCHOOL_ADMIN'].includes(role)) {
    const [adminRole] = await db.select({ schoolId: schoolAdminRoles.schoolId })
      .from(schoolAdminRoles)
      .where(and(eq(schoolAdminRoles.userId, actor.id), eq(schoolAdminRoles.isActive, true)))
      .limit(1)
    schoolId = adminRole?.schoolId || null
  } else if (role === 'TEACHER') {
    const [profile] = await db.select({ schoolId: teacher.schoolId })
      .from(teacher).where(eq(teacher.userId, actor.id)).limit(1)
    schoolId = profile?.schoolId || schoolId
  } else if (role === 'PARENT') {
    const [profile] = await db.select({ schoolId: parent.schoolId })
      .from(parent).where(eq(parent.userId, actor.id)).limit(1)
    schoolId = profile?.schoolId || schoolId
  } else if (role === 'STUDENT' || role === 'PUPIL') {
    const [profile] = await db.select({ schoolId: student.schoolId })
      .from(student).where(eq(student.userId, actor.id)).limit(1)
    schoolId = profile?.schoolId || schoolId
  }

  if (!schoolId) redirect('/dashboard-redirect')
  const [schoolRecord] = await db.select({ code: school.code, name: school.name, logoUrl: school.logoUrl })
    .from(school).where(eq(school.id, schoolId)).limit(1)
  if (!schoolRecord) redirect('/dashboard-redirect')

  const isSchoolReferrer = ['ADMIN', 'SCHOOL_ADMIN'].includes(role)
  const referral = isSchoolReferrer
    ? await getOrCreateReferralCode({ type: 'SCHOOL', schoolId })
    : await getOrCreateReferralCode({ type: 'MEMBER', userId: actor.id, schoolId })
  const [rewardStats] = await db.select({
    paid: sql<string>`coalesce(sum(case when ${referralReward.status} = 'PAID' then ${referralReward.amount} else 0 end), 0)`,
    pending: sql<string>`coalesce(sum(case when ${referralReward.status} = 'PENDING' then ${referralReward.amount} else 0 end), 0)`,
    successful: sql<number>`count(*) filter (where ${referralReward.status} = 'PAID')`,
  }).from(referralReward).where(eq(referralReward.referralCodeId, referral.id))
  const referredRows = await db.select({
    id: referralReward.id,
    amount: referralReward.amount,
    rewardType: referralReward.rewardType,
    completedAt: referralReward.completedAt,
    createdAt: referralReward.createdAt,
    referredSchoolName: school.name,
    referredUserName: user.name,
  }).from(referralReward)
    .leftJoin(user, eq(referralReward.referredUserId, user.id))
    .leftJoin(school, eq(referralReward.referredSchoolId, school.id))
    .where(and(
      eq(referralReward.referralCodeId, referral.id),
      eq(referralReward.status, 'PAID'),
    ))
    .orderBy(desc(referralReward.completedAt))
    .limit(100)
  const referredPeople = referredRows.map((row) => ({
    id: row.id,
    kind: row.rewardType === 'SCHOOL_REGISTRATION' ? 'School' as const : 'User' as const,
    name: row.referredSchoolName || row.referredUserName || 'Referred account',
    amount: Number(row.amount).toFixed(2),
    registeredAt: (row.completedAt || row.createdAt).toISOString(),
  }))
  const layoutRole = isSchoolReferrer
    ? 'admin'
    : role === 'TEACHER' ? 'teacher' : role === 'PARENT' ? 'parent' : 'student'

  return (
    <DashboardLayout role={layoutRole} schoolId={schoolId}>
      <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8">
        <ReferralSharePanel
          schoolName={schoolRecord.name}
          schoolCode={schoolRecord.code}
          schoolLogoUrl={schoolRecord.logoUrl}
          schoolReferralCode={isSchoolReferrer ? referral.code : undefined}
          memberReferralCode={!isSchoolReferrer ? referral.code : undefined}
          paidRewards={Number(rewardStats?.paid || 0).toFixed(2)}
          pendingRewards={Number(rewardStats?.pending || 0).toFixed(2)}
          successfulReferrals={Number(rewardStats?.successful || 0)}
          referredPeople={referredPeople}
        />
      </main>
    </DashboardLayout>
  )
}
