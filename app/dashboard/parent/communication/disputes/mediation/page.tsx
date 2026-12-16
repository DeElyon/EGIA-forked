'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { Bell } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'parent' as any
  const title = 'Mediation'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={Bell}
    />
  )
}
