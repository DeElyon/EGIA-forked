'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { GraduationCap } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'teacher' as any
  const title = 'Performance Review'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={GraduationCap}
    />
  )
}
