'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { Activity } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'Attendance Summary'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={Activity}
    />
  )
}
