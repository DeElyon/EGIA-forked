'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { Calendar } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'Export'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={Calendar}
    />
  )
}
