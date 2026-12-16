'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { CreditCard } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'parent' as any
  const title = 'Pending Fees'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={CreditCard}
    />
  )
}
