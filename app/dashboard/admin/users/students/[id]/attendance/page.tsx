'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { Users } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'Attendance'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={Users}
    />
  )
}
