import type { ReactNode } from 'react'
import { requireDashboardRole } from '@/lib/auth/dashboard-access'
import { getSchoolSubscriptionState } from '@/lib/auth/school-subscription'
import { SchoolRenewalLock } from '@/components/admin/SchoolRenewalLock'
import { SchoolAccessLocked } from '@/components/auth/SchoolAccessLocked'
import { SchoolDeletionRealtimeGate } from '@/components/realtime/SchoolDeletionRealtimeGate'

export default async function TeacherDashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireDashboardRole(['TEACHER', 'SUPER_ADMIN'])
  if (user.role !== 'SUPER_ADMIN') {
    const subscription = await getSchoolSubscriptionState(user.id)
    const gate = subscription ? <SchoolDeletionRealtimeGate schoolId={subscription.schoolId} /> : null
    if (subscription?.lockedForDeletion) return <>{gate}<SchoolAccessLocked schoolName={subscription.schoolName} adminEmail={subscription.adminEmail} message="A school account deletion request is awaiting Super Admin review. Portal access will return only if the request is withdrawn." /></>
    if (subscription?.lockedForRenewal) return <>{gate}<SchoolRenewalLock schoolId={subscription.schoolId} schoolName={subscription.schoolName} adminEmail={subscription.adminEmail} dueAt={subscription.dueAt.toISOString()} canPay={false} /></>
    if (subscription && subscription.paymentStatus !== 'PAID') return <>{gate}<SchoolAccessLocked schoolName={subscription.schoolName} adminEmail={subscription.adminEmail} /></>
    return <>{gate}{children}</>
  }
  return children
}
