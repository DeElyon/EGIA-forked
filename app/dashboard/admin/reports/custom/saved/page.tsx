'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { TrendingUp } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'Saved'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={TrendingUp}
    />
  )
}
