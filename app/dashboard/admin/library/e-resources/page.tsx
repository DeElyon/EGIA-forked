'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { FileText } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'E Resources'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={FileText}
    />
  )
}
