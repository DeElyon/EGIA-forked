'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { Activity } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'Scheme Of Work'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={Activity}
    />
  )
}
