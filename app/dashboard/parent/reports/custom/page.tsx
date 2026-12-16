'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { TrendingUp } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'parent' as any
  const title = 'Custom'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={TrendingUp}
    />
  )
}
