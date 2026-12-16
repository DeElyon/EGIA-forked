'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { Users } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'student' as any
  const title = 'Upcoming Assessments'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={Users}
    />
  )
}
