'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { Bell } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'In Progress'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={Bell}
    />
  )
}
