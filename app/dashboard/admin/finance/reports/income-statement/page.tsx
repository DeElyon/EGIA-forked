'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { CreditCard } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'Income Statement'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={CreditCard}
    />
  )
}
