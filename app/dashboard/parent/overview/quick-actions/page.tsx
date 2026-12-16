'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { Activity } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'parent' as any
  const title = 'Quick Actions'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={Activity}
    />
  )
}
