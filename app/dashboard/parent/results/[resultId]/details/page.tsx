'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { BookOpen } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'parent' as any
  const title = 'Details'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={BookOpen}
    />
  )
}
