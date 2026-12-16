'use client'

import { FunctionalDashboardPage } from '@/components/dashboard/FunctionalDashboardPage'
import { Calendar } from 'lucide-react'

export default function Page({ params }: { params: any }) {
  const role = 'parent' as any
  const title = 'Timetable'
  return (
    <FunctionalDashboardPage
      role={role}
      title={title}
      icon={Calendar}
    />
  )
}
