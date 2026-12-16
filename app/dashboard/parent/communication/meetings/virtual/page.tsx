'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { Bell } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'parent' as any
  const title = 'Virtual'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={Bell}
    />
  )
}
