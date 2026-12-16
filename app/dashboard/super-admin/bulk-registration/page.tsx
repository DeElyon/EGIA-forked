'use client'

import { BulkRegistrationPage } from '@/components/admin/bulk-registration-page'
import { BulkSchoolRegistration } from '@/components/admin/bulk-school-registration'
import { useState } from 'react'

export default function SuperAdminBulkRegistrationPage() {
  return <BulkRegistrationModes />
}

function BulkRegistrationModes() {
  const [mode, setMode] = useState<'schools' | 'members'>('schools')
  return <>
    <nav className="mx-auto flex max-w-5xl gap-2 px-5 pt-5 sm:px-8" aria-label="Bulk registration type">
      <button type="button" onClick={() => setMode('schools')} className={`rounded-lg px-4 py-2 text-sm font-semibold ${mode === 'schools' ? 'bg-indigo-700 text-white' : 'border bg-white'}`}>Schools</button>
      <button type="button" onClick={() => setMode('members')} className={`rounded-lg px-4 py-2 text-sm font-semibold ${mode === 'members' ? 'bg-indigo-700 text-white' : 'border bg-white'}`}>School members</button>
    </nav>
    {mode === 'schools' ? <BulkSchoolRegistration /> : <BulkRegistrationPage superAdminMode />}
  </>
}
