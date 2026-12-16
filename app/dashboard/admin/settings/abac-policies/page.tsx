'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { ShieldCheck } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'Abac Policies'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={ShieldCheck}
    />
  )
}
