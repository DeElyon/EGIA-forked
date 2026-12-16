'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { GraduationCap } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'parent' as any
  const title = 'Teachers'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={GraduationCap}
    />
  )
}
