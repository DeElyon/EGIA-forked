'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { Users } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'Edit'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={Users}
    />
  )
}
