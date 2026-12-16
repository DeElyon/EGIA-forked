'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { GraduationCap } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'Performance'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={GraduationCap}
    />
  )
}
