'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { BookOpen } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'admin' as any
  const title = 'Grade System'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={BookOpen}
    />
  )
}
