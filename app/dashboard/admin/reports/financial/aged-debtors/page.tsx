'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { TrendingUp } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'Aged Debtors'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={TrendingUp}
    />
  )
}
