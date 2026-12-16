'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { ShieldCheck } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'parent' as any
  const title = '2Fa'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={ShieldCheck}
    />
  )
}
