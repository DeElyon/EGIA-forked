'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { generateReactHelpers } from '@uploadthing/react'
import type { OurFileRouter } from '@/app/api/uploadthing/core'
import {
  ArrowLeft, BriefcaseBusiness, Check, ChevronLeft, ChevronRight, GraduationCap,
  LoaderCircle, Plus, ShieldCheck, Trash2, Upload, Users, Wallet,
} from 'lucide-react'
import DashboardLayout from '@/components/layout/dashboard-layout'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { getBulkRegistrationParents, getBulkRegistrationSchools, registerSchoolMembersInBulk, retrySchoolRegistrationBatchPaymentAction } from '@/app/actions/school-bulk-registration'
import { downloadCsv } from '@/lib/download-csv'

type RoleKey = 'students' | 'teachers' | 'parents' | 'admins'
type RegistrationRecord = Record<string, unknown>
type RegistrationResult = {
  batchId: string | null; checkoutUrl: string | null; paymentInitializationFailed: boolean
  admissionNumbers: string[]; staffCodes: string[]; studentCount: number; teacherCount: number
  parentCount: number; adminCount: number; totalAmount: number; emailDeliveryFailures: string[]
  credentials: Array<{ email: string; password: string }>
}
type StudentCharge = { name: string }
type SchoolOption = { id: string; name: string; code: string }
type FieldConfig = { name: string; label: string; kind?: 'select' | 'date' | 'textarea' | 'list' | 'checkbox' | 'parent'; required?: boolean; options?: string[]; placeholder?: string }
type ParentOption = { email: string; firstName: string; lastName: string }

const { useUploadThing } = generateReactHelpers<OurFileRouter>()
const ROLE_CONFIG: Record<RoleKey, { label: string; singular: string; icon: typeof Users; fields: FieldConfig[] }> = {
  students: { label: 'Students', singular: 'student', icon: GraduationCap, fields: [
    { name: 'firstName', label: 'First name', required: true }, { name: 'middleName', label: 'Middle name' }, { name: 'lastName', label: 'Last name', required: true },
    { name: 'gender', label: 'Gender', kind: 'select', required: true, options: ['Male', 'Female'] }, { name: 'email', label: 'Email address', required: true },
    { name: 'class', label: 'Class', kind: 'select', required: true, options: ['Primary 3', 'Primary 4', 'Primary 5', 'Primary 6', 'Basic 5', 'Basic 6', 'JSS1', 'JSS2', 'JSS3', 'SSS1', 'SSS2', 'SSS3'] },
    { name: 'department', label: 'Department' }, { name: 'dateOfBirth', label: 'Date of birth', kind: 'date', required: true }, { name: 'dateOfResumption', label: 'Resumption date', kind: 'date', required: true },
    { name: 'academicSession', label: 'Academic session', required: true, placeholder: '2026/2027' }, { name: 'term', label: 'Term', kind: 'select', required: true, options: ['First Term', 'Second Term', 'Third Term'] },
    { name: 'subjectsDone', label: 'Subjects', kind: 'list', required: true, placeholder: 'Mathematics, English, Basic Science' }, { name: 'parentEmail', label: 'Linked parent', kind: 'parent', required: true, placeholder: 'Search a parent by name or email' },
  ] },
  teachers: { label: 'Teachers', singular: 'teacher', icon: BriefcaseBusiness, fields: [
    { name: 'firstName', label: 'First name', required: true }, { name: 'lastName', label: 'Last name', required: true }, { name: 'gender', label: 'Gender', kind: 'select', required: true, options: ['Male', 'Female'] },
    { name: 'email', label: 'Email address', required: true }, { name: 'phoneNumber', label: 'Phone number', required: true }, { name: 'type', label: 'Employment type', kind: 'select', options: ['FULL_TIME', 'PART_TIME'] },
    { name: 'resumptionDate', label: 'Resumption date', kind: 'date' }, { name: 'resumptionTime', label: 'Resumption time' }, { name: 'department', label: 'Department' },
    { name: 'qualification', label: 'Qualification' }, { name: 'specialization', label: 'Specialization' }, { name: 'handlingClasses', label: 'Classes handled', kind: 'list', placeholder: 'JSS1, JSS2' },
    { name: 'teachingSubjects', label: 'Teaching subjects', kind: 'list', placeholder: 'Mathematics, Physics' }, { name: 'presentDays', label: 'Working days', kind: 'list', placeholder: 'Monday, Tuesday, Wednesday' },
    { name: 'bio', label: 'Short bio', kind: 'textarea' }, { name: 'applicationLetterUrl', label: 'Application letter URL' }, { name: 'cvUrl', label: 'CV URL' },
    { name: 'isAlsoParent', label: 'This teacher is also a parent', kind: 'checkbox' }, { name: 'wardAdmissionNumber', label: 'Ward admission number' },
  ] },
  parents: { label: 'Parents', singular: 'parent or guardian', icon: Users, fields: [
    { name: 'firstName', label: 'First name', required: true }, { name: 'lastName', label: 'Last name', required: true }, { name: 'gender', label: 'Gender', kind: 'select', required: true, options: ['Male', 'Female'] },
    { name: 'email', label: 'Email address', required: true }, { name: 'phoneNumber', label: 'Phone number', required: true }, { name: 'occupation', label: 'Occupation', required: true },
    { name: 'address', label: 'Home address' }, { name: 'wardAdmissionNumbers', label: 'Ward admission numbers', kind: 'list', placeholder: 'Existing admission numbers, separated by commas' },
  ] },
  admins: { label: 'Administrators', singular: 'administrator', icon: ShieldCheck, fields: [
    { name: 'firstName', label: 'First name', required: true }, { name: 'lastName', label: 'Last name', required: true }, { name: 'email', label: 'Email address', required: true },
    { name: 'adminLevel', label: 'Access level', kind: 'select', required: true, options: ['VICE_PRINCIPAL_ACADEMICS', 'VICE_PRINCIPAL_ADMIN', 'HOD_SCIENCE', 'HOD_ARTS', 'HOD_COMMERCIAL'] },
  ] },
}

const emptyRecords = (): Record<RoleKey, RegistrationRecord[]> => ({ students: [], teachers: [], parents: [], admins: [] })
const displayName = (record: RegistrationRecord) => [record.firstName, record.middleName, record.lastName].filter(Boolean).join(' ') || 'New record'

function PassportPhoto({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState(0)
  const { startUpload, isUploading } = useUploadThing('receiptUploader', {
    onUploadProgress: setProgress,
    onUploadError: (error) => { toast.error(error.message || 'Photo upload failed.') },
  })
  const upload = async (file?: File) => {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { toast.error('Choose a JPG, PNG, or WebP passport photo.'); return }
    if (file.size > 4 * 1024 * 1024) { toast.error('Choose a photo smaller than 4 MB.'); return }
    try {
      const uploaded = await startUpload([file])
      const url = uploaded?.[0]?.ufsUrl ?? uploaded?.[0]?.url
      if (!url || !url.startsWith('https://')) throw new Error('The photo upload did not return a secure URL.')
      onChange(url)
      toast.success('Passport photo added.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Photo upload failed.') }
    finally { if (inputRef.current) inputRef.current.value = '' }
  }
  return <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center">
    <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">{value ? <img src={value} alt="Passport photo preview" className="size-full object-cover" /> : <Users className="size-8 text-slate-300" />}</div>
    <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-900">Passport photograph <span className="text-rose-600">*</span></p><p className="mt-1 text-xs leading-5 text-slate-500">Use a clear JPG, PNG, or WebP portrait up to 4 MB.</p>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => void upload(event.target.files?.[0])} />
      <Button type="button" variant="outline" disabled={isUploading} onClick={() => inputRef.current?.click()} className="mt-3 gap-2">{isUploading ? <><LoaderCircle className="size-4 animate-spin" />Uploading {Math.round(progress)}%</> : <><Upload className="size-4" />{value ? 'Change photo' : 'Add passport photo'}</>}</Button>
    </div>
  </div>
}

export function BulkRegistrationPage({ superAdminMode = false }: { superAdminMode?: boolean }) {
  const router = useRouter()
  const [activeRole, setActiveRole] = useState<RoleKey>('students')
  const [records, setRecords] = useState<Record<RoleKey, RegistrationRecord[]>>(emptyRecords)
  const [draft, setDraft] = useState<RegistrationRecord>({ type: 'FULL_TIME', isAlsoParent: false })
  const [editing, setEditing] = useState<{ role: RoleKey; index: number } | null>(null)
  const [flipping, setFlipping] = useState(false)
  const [loading, setLoading] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [result, setResult] = useState<RegistrationResult | null>(null)
  const [checkout, setCheckout] = useState<string | null>(null)
  const [checkoutStudents, setCheckoutStudents] = useState<StudentCharge[]>([])
  const [schools, setSchools] = useState<SchoolOption[]>([])
  const [parentOptions, setParentOptions] = useState<ParentOption[]>([])
  const [credentials, setCredentials] = useState<Array<{ email: string; password: string }>>([])
  const [selectedSchoolId, setSelectedSchoolId] = useState('')
  const swipeStart = useRef<{ x: number; y: number } | null>(null)
  const totalRecords = useMemo(() => Object.values(records).reduce((sum, items) => sum + items.length, 0), [records])
  const config = ROLE_CONFIG[activeRole]
  const activeRecords = records[activeRole]
  const personPosition = editing?.role === activeRole ? editing.index + 1 : activeRecords.length + 1
  const progressSteps = Math.max(activeRecords.length + 1, 1)

  useEffect(() => {
    if (!superAdminMode) return
    void getBulkRegistrationSchools().then(setSchools).catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Schools could not be loaded.')
    })
  }, [superAdminMode])

  useEffect(() => {
    const selectedSchool = schools.find((school) => school.id === selectedSchoolId)
    if (superAdminMode && !selectedSchool) {
      setParentOptions([])
      return
    }
    let active = true
    void getBulkRegistrationParents(
      superAdminMode && selectedSchool
        ? { schoolId: selectedSchool.id, registrationCode: selectedSchool.code }
        : undefined,
    ).then((parents) => { if (active) setParentOptions(parents) }).catch((error: unknown) => {
      if (!active) return
      setParentOptions([])
      toast.error(error instanceof Error ? error.message : 'Parent accounts could not be loaded.')
    })
    return () => { active = false }
  }, [superAdminMode, selectedSchoolId, schools])

  const updateDraft = (name: string, value: unknown) => setDraft((current) => ({ ...current, [name]: value }))
  const completePerson = () => {
    const missing = config.fields.filter((field) => field.required && !String(draft[field.name] ?? '').trim())
    if (missing.length) {
      toast.error(`Complete: ${missing[0].label}.`)
      document.getElementById(`field-${missing[0].name}`)?.focus()
      return
    }
    if (!String(draft.profileImage ?? '')) { toast.error('Add a passport photograph before continuing.'); return }
    const email = String(draft.email ?? '').trim().toLowerCase()
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast.error('Enter a valid email address.'); document.getElementById('field-email')?.focus(); return }
    if (email && Object.entries(records).some(([role, roleRecords]) => roleRecords.some((record, index) =>
      String(record.email || '').toLowerCase() === email && !(editing?.role === role && editing.index === index),
    ))) { toast.error('This email is already used by another person in the batch.'); document.getElementById('field-email')?.focus(); return }
    const phoneNumber = String(draft.phoneNumber || '').trim()
    if (phoneNumber && (phoneNumber.length < 10 || phoneNumber.length > 20)) { toast.error('Enter a valid phone number.'); document.getElementById('field-phoneNumber')?.focus(); return }
    const parentEmail = String(draft.parentEmail || '').trim().toLowerCase()
    const parentExists = parentOptions.some((option) => option.email.toLowerCase() === parentEmail)
      || records.parents.some((record) => String(record.email || '').toLowerCase() === parentEmail)
      || records.teachers.some((record) => Boolean(record.isAlsoParent) && String(record.email || '').toLowerCase() === parentEmail)
    if (activeRole === 'students' && !parentExists) { toast.error('Choose a parent account in this school.'); document.getElementById('field-parentEmail')?.focus(); return }
    if (totalRecords >= 100 && !editing) { toast.error('A registration batch can contain up to 100 people.'); return }
    const person = { ...draft, email }
    if (editing) {
      setRecords((current) => ({ ...current, [editing.role]: current[editing.role].map((item, index) => index === editing.index ? person : item) }))
      const nextIndex = editing.index + 1
      if (nextIndex < records[editing.role].length) {
        setEditing({ role: editing.role, index: nextIndex })
        setDraft({ ...records[editing.role][nextIndex] })
      } else {
        setEditing(null)
        setDraft({ type: 'FULL_TIME', isAlsoParent: false })
      }
      toast.success('Registration saved.')
      return
    }
    setRecords((current) => ({ ...current, [activeRole]: [...current[activeRole], person] }))
    setFlipping(true)
    window.setTimeout(() => { setDraft({ type: 'FULL_TIME', isAlsoParent: false }); setFlipping(false) }, 300)
    toast.success(`${displayName(person)} added. Continue with the next person.`)
  }

  const removePerson = (role: RoleKey, index: number) => setRecords((current) => ({ ...current, [role]: current[role].filter((_, itemIndex) => itemIndex !== index) }))
  const editPerson = (role: RoleKey, index: number) => {
    setActiveRole(role); setEditing({ role, index }); setDraft({ ...records[role][index] });
    document.getElementById('person-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const openPreviousCard = () => {
    if (editing?.role === activeRole && editing.index > 0) {
      editPerson(activeRole, editing.index - 1)
      return
    }
    if (!editing && activeRecords.length > 0) editPerson(activeRole, activeRecords.length - 1)
  }
  const duplicatePrevious = () => {
    const previous = activeRecords.at(-1)
    if (!previous) return
    setDraft({ ...previous, firstName: '', middleName: '', lastName: '', email: '', profileImage: '', type: previous.type || 'FULL_TIME', isAlsoParent: false })
    setEditing(null)
  }
  const changeRole = (role: RoleKey) => { if (editing) return; setActiveRole(role); setDraft({ type: 'FULL_TIME', isAlsoParent: false }) }

  const startRegistration = async () => {
    if (loading || totalRecords === 0) return
    if (superAdminMode && !selectedSchoolId) { toast.error('Select a school before registering members.'); return }
    setLoading(true); setResult(null); setCheckout(null); setCheckoutStudents([])
    try {
      const studentsForPayment = records.students.map((record) => ({ name: displayName(record) }))
      const selectedSchool = schools.find((school) => school.id === selectedSchoolId)
      const response = await registerSchoolMembersInBulk(records, superAdminMode && selectedSchool ? { schoolId: selectedSchool.id, registrationCode: selectedSchool.code } : undefined)
      setResult(response); setRecords(emptyRecords()); setDraft({ type: 'FULL_TIME', isAlsoParent: false })
      setCredentials(response.credentials)
      setCheckoutStudents(studentsForPayment)
      setCheckout(response.checkoutUrl)
      if (response.paymentInitializationFailed) toast.error('The student batch is saved, but checkout could not start. Retry below.')
      else if (response.studentCount === 0) toast.success('School accounts registered.')
      else toast.success('Student registration batch prepared. Complete payment to activate student accounts.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Registration could not be completed.') }
    finally { setLoading(false) }
  }
  const retryPayment = async () => {
    if (!result?.batchId) return
    setRetrying(true)
    try {
      const selectedSchool = schools.find((school) => school.id === selectedSchoolId)
      const response = await retrySchoolRegistrationBatchPaymentAction(
        result.batchId,
        superAdminMode && selectedSchool
          ? { schoolId: selectedSchool.id, registrationCode: selectedSchool.code }
          : undefined,
      )
      setCheckout(response.checkoutUrl)
    }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Payment could not be started.') }
    finally { setRetrying(false) }
  }

  return <DashboardLayout role={superAdminMode ? 'super-admin' : 'admin'}><main className="mx-auto max-w-6xl space-y-7 px-4 py-6 sm:px-8 sm:py-9">
    <button type="button" onClick={() => router.back()} className="inline-flex items-center gap-2 text-sm font-semibold text-slate-500 transition hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"><ArrowLeft className="size-4" /> Back to school directory</button>
    <header className="grid gap-6 rounded-3xl bg-[#172f63] p-6 text-white sm:grid-cols-[1fr_auto] sm:items-end sm:p-9">
      <div className="max-w-2xl"><div className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-white/10 text-emerald-300"><Users className="size-5" /></div><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Register people, one at a time</h1><p className="mt-3 max-w-xl text-sm leading-6 text-blue-100 sm:text-base">Add each person’s details and passport photo, then review everyone together. Student sign-in accounts are created only after Paystack confirms the batch fee.</p></div>
      <div className="flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-3"><Users className="size-5 text-emerald-300" /><div><p className="text-2xl font-semibold tabular-nums">{totalRecords}<span className="text-sm font-medium text-blue-100"> / 100</span></p><p className="text-xs text-blue-100">people ready</p></div></div>
    </header>
    {superAdminMode && <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5" aria-labelledby="bulk-school-title"><h2 id="bulk-school-title" className="font-semibold text-amber-950">Select a school</h2><p className="mt-1 text-sm text-amber-900">Choose the school to receive these accounts. Its registration code is checked when you submit.</p><select aria-label="School for bulk registration" value={selectedSchoolId} onChange={(event) => setSelectedSchoolId(event.target.value)} className="mt-3 min-h-11 w-full rounded-xl border border-amber-300 bg-white px-3 text-sm text-slate-900 sm:max-w-lg"><option value="">Select a school</option>{schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}</select></section>}
    <section aria-label="Registration information" className="grid gap-3 sm:grid-cols-3">
      <div className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4"><Check className="mt-0.5 size-5 shrink-0 text-emerald-700" /><p className="text-sm leading-5 text-slate-600">Every person needs a passport photograph. Account details are checked securely on the server.</p></div>
      <div className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4"><Wallet className="mt-0.5 size-5 shrink-0 text-indigo-700" /><p className="text-sm leading-5 text-slate-600">Student registration costs ₦2,161.25 each. Student fees are paid together at checkout.</p></div>
      <div className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-amber-700" /><p className="text-sm leading-5 text-slate-600">People in your batch receive a temporary password by email and change it at first sign-in.</p></div>
    </section>

    <div id="person-form" className="grid scroll-mt-6 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card className="overflow-hidden rounded-3xl border-slate-200 shadow-sm"><div className="border-b border-slate-100 px-5 py-5 sm:px-7"><div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">{editing ? `Edit ${ROLE_CONFIG[editing.role].singular}` : `${ROLE_CONFIG[activeRole].singular} ${personPosition} of ${progressSteps}`}</p><h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">{editing ? `Update ${ROLE_CONFIG[editing.role].singular}` : 'Add a person'}</h2></div><span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">{totalRecords} added</span></div>
        <div className="mt-4 flex items-center gap-2" aria-label={`${Math.max(0, personPosition - 1)} of ${progressSteps} ${ROLE_CONFIG[activeRole].label.toLowerCase()} complete`}>
          {Array.from({ length: progressSteps }, (_, index) => <span key={index} className={`size-2.5 rounded-full ${index < personPosition - 1 ? 'bg-emerald-600' : index === personPosition - 1 ? 'bg-indigo-700 ring-4 ring-indigo-100' : 'bg-slate-200'}`} />)}
          <span className="ml-1 text-xs text-slate-500">{Math.max(0, personPosition - 1)} completed</span>
        </div>
        {!editing && <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">{(Object.keys(ROLE_CONFIG) as RoleKey[]).map((key) => { const Icon = ROLE_CONFIG[key].icon; return <button type="button" key={key} onClick={() => changeRole(key)} className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border px-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${activeRole === key ? 'border-indigo-700 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}><Icon className="size-4" />{ROLE_CONFIG[key].label}</button> })}</div>}
      </div><CardContent onTouchStart={(event) => { const touch = event.changedTouches[0]; if (touch) swipeStart.current = { x: touch.clientX, y: touch.clientY } }} onTouchEnd={(event) => { const touch = event.changedTouches[0]; const start = swipeStart.current; swipeStart.current = null; if (!touch || !start) return; const deltaX = touch.clientX - start.x; const deltaY = touch.clientY - start.y; if (Math.abs(deltaX) < 80 || Math.abs(deltaX) < Math.abs(deltaY)) return; if (deltaX < 0) completePerson(); else openPreviousCard() }} className={`space-y-6 p-5 transition duration-300 motion-reduce:duration-150 sm:p-7 ${flipping ? '-translate-x-8 opacity-0 motion-reduce:translate-x-0' : 'translate-x-0 opacity-100'}`}>
        <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">{config.fields.map((field) => <div key={field.name} className={field.kind === 'textarea' ? 'sm:col-span-2' : ''}>
          {field.kind === 'checkbox' ? <label className="flex min-h-11 items-center gap-3 rounded-xl border border-slate-200 px-3 text-sm text-slate-700"><input type="checkbox" checked={Boolean(draft[field.name])} onChange={(event) => updateDraft(field.name, event.target.checked)} className="size-4 accent-indigo-700" />{field.label}</label> : <><Label htmlFor={`field-${field.name}`} className="mb-1.5 block text-sm font-medium text-slate-700">{field.label}{field.required && <span className="ml-1 text-rose-600">*</span>}</Label>
            {field.kind === 'parent' ? <>
              <input id={`field-${field.name}`} type="search" list="bulk-parent-options" required={field.required} value={String(draft[field.name] ?? '')} onChange={(event) => updateDraft(field.name, event.target.value.trim().toLowerCase())} placeholder={field.placeholder} className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm outline-none placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-600" />
              <datalist id="bulk-parent-options">{parentOptions.map((parentOption) => <option key={parentOption.email} value={parentOption.email}>{parentOption.firstName} {parentOption.lastName}</option>)}</datalist>
              {String(draft[field.name] || '').length > 0 && !parentOptions.some((parentOption) => parentOption.email.toLowerCase() === String(draft[field.name]).toLowerCase()) && <p className="mt-1 text-xs text-amber-800">No matching parent account in this school. Ask them to register first.</p>}
              {parentOptions.length === 0 && <p className="mt-1 text-xs text-amber-800">No parent accounts were found in this school.</p>}
            </> : field.kind === 'select' ? <select id={`field-${field.name}`} required={field.required} value={String(draft[field.name] ?? (field.name === 'type' ? 'FULL_TIME' : ''))} onChange={(event) => updateDraft(field.name, event.target.value)} className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"><option value="">Select {field.label.toLowerCase()}</option>{field.options?.map((option) => <option key={option} value={option}>{option.replaceAll('_', ' ')}</option>)}</select>
              : field.kind === 'textarea' ? <textarea id={`field-${field.name}`} value={String(draft[field.name] ?? '')} onChange={(event) => updateDraft(field.name, event.target.value)} rows={3} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-indigo-600" />
                : <input id={`field-${field.name}`} required={field.required} type={field.kind === 'date' ? 'date' : field.name === 'email' ? 'email' : 'text'} value={field.kind === 'list' ? Array.isArray(draft[field.name]) ? (draft[field.name] as string[]).join(', ') : '' : String(draft[field.name] ?? '')} onChange={(event) => updateDraft(field.name, field.kind === 'list' ? event.target.value.split(',').map((item) => item.trim()).filter(Boolean) : event.target.value)} placeholder={field.placeholder} className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm outline-none placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-600" />}</>}
        </div>)}</div>
        <PassportPhoto value={String(draft.profileImage ?? '')} onChange={(url) => updateDraft('profileImage', url)} />
        {activeRole === 'students' && <p className="rounded-xl bg-indigo-50 px-4 py-3 text-xs leading-5 text-indigo-900">Link each student to a parent account in this school. If the parent is not listed, ask them to register first.</p>}
        <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between"><Button type="button" variant="ghost" disabled={!((editing?.role === activeRole && editing.index > 0) || (!editing && activeRecords.length > 0))} onClick={openPreviousCard} className="gap-2"><ChevronLeft className="size-4" />Previous</Button><div className="flex flex-col gap-2 sm:flex-row">{!editing && activeRecords.length > 0 && <Button type="button" variant="outline" onClick={duplicatePrevious} className="min-h-11">Duplicate previous</Button>}<Button type="button" onClick={completePerson} disabled={flipping} className="min-h-11 gap-2 bg-[#172f63] px-5 text-white hover:bg-[#203e7d]">{editing ? <><Check className="size-4" />Save & Next</> : <>Save & Next<ChevronRight className="size-4" /></>}</Button></div></div>
      </CardContent></Card>

      <Card className="h-fit rounded-3xl border-slate-200 shadow-sm"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-5"><div><h2 className="font-semibold text-slate-900">Batch list</h2><p className="mt-1 text-xs text-slate-500">Review or edit before registering</p></div><span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800">{totalRecords}/100</span></div>
        <CardContent className="p-3"><div className="max-h-[480px] space-y-2 overflow-y-auto">{(Object.keys(ROLE_CONFIG) as RoleKey[]).flatMap((role) => records[role].map((record, index) => { const Icon = ROLE_CONFIG[role].icon; return <div key={`${role}-${String(record.email)}-${index}`} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3"><img src={String(record.profileImage)} alt="" className="size-11 shrink-0 rounded-full bg-slate-100 object-cover" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-900">{displayName(record)}</p><p className="truncate text-xs text-slate-500">{ROLE_CONFIG[role].singular} · {String(record.email)}</p></div><Icon className="size-4 shrink-0 text-slate-400" /><button type="button" onClick={() => editPerson(role, index)} aria-label={`Edit ${displayName(record)}`} className="rounded-lg p-2 text-indigo-700 hover:bg-indigo-50">Edit</button><button type="button" onClick={() => removePerson(role, index)} aria-label={`Remove ${displayName(record)}`} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><Trash2 className="size-4" /></button></div> }))}
          {totalRecords === 0 && <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-9 text-center"><div className="mx-auto flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Plus className="size-5" /></div><p className="mt-3 text-sm font-medium text-slate-800">Your batch is empty</p><p className="mt-1 text-xs leading-5 text-slate-500">Add each person here as you complete their details and photo.</p></div>}
        </div>{totalRecords > 0 && <Button type="button" onClick={startRegistration} disabled={loading} className="mt-4 min-h-12 w-full gap-2 bg-[#172f63] text-white hover:bg-[#203e7d]">{loading ? <><LoaderCircle className="size-4 animate-spin" />Registering batch…</> : <><Check className="size-4" />Register all ({totalRecords})</>}</Button>}
        <p className="px-2 pb-1 pt-3 text-center text-[11px] leading-4 text-slate-500">All people are submitted together. Review the list before registering.</p></CardContent></Card>
    </div>

    {result && result.studentCount > 0 && <Card className="rounded-3xl border-indigo-200 bg-indigo-50/50"><CardContent className="space-y-4 p-5 sm:p-7"><div><p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Payment required to activate students</p><h2 className="mt-1 text-xl font-semibold text-slate-900">Review student registration charges</h2><p className="mt-1 text-sm text-slate-600">Student accounts remain pending until Paystack confirms this payment.</p></div><div className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="grid grid-cols-[1fr_auto_auto] gap-3 border-b border-slate-100 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-500"><span>Student / pupil</span><span className="text-right">Base + fee</span><span className="text-right">Total</span></div>{checkoutStudents.map((person, index) => <div key={`${person.name}-${index}`} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 border-b border-slate-100 px-4 py-3 text-sm last:border-0"><span className="truncate font-medium text-slate-800">{person.name}</span><span className="text-right text-xs text-slate-500">₦2,000 + ₦161.25</span><span className="text-right font-semibold tabular-nums text-slate-900">₦2,161.25</span></div>)}<div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-4"><span className="font-semibold text-slate-800">Total due for {result.studentCount} student{result.studentCount === 1 ? '' : 's'}</span><span className="text-lg font-bold tabular-nums text-indigo-900">₦{result.totalAmount.toLocaleString('en-NG', { minimumFractionDigits: 2 })}</span></div></div>{checkout ? <Button type="button" onClick={() => window.location.assign(checkout)} className="min-h-12 w-full gap-2 bg-[#172f63] text-white hover:bg-[#203e7d]">Pay ₦{result.totalAmount.toLocaleString('en-NG', { minimumFractionDigits: 2 })} with Paystack</Button> : result.paymentInitializationFailed && result.batchId ? <Button onClick={retryPayment} disabled={retrying} className="min-h-12 w-full">{retrying ? <><LoaderCircle className="mr-2 size-4 animate-spin" />Preparing checkout</> : 'Retry secure checkout'}</Button> : null}</CardContent></Card>}
    {result && <Card className="rounded-2xl border-emerald-200 bg-emerald-50/60"><CardContent className="space-y-3 p-5"><h2 className="font-semibold text-emerald-950">{result.studentCount > 0 ? 'Student batch saved — payment pending' : 'Registration complete'}</h2><p className="text-sm text-emerald-900">{result.studentCount} student enrollments, {result.teacherCount} teachers, {result.parentCount} parents, and {result.adminCount} administrators processed.</p>{result.emailDeliveryFailures.length > 0 && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Welcome emails failed for: {result.emailDeliveryFailures.join(', ')}. These users need a password reset before signing in.</p>}{result.admissionNumbers.length > 0 && <p className="break-all text-sm text-slate-700"><strong>Admission numbers:</strong> {result.admissionNumbers.join(', ')}</p>}{result.staffCodes.length > 0 && <p className="break-all text-sm text-slate-700"><strong>Staff IDs:</strong> {result.staffCodes.join(', ')}</p>}{result.studentCount > 0 && <p className="text-sm font-medium text-amber-800">Student sign-in accounts are provisioned only after Paystack confirms the batch payment.</p>}</CardContent></Card>}
    {credentials.length > 0 && <Card className="rounded-2xl border-indigo-200 bg-indigo-50/60"><CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold text-indigo-950">Temporary credentials</h2><p className="mt-1 text-sm text-indigo-900">Download this file now. Passwords are only held in this page session and are not stored in the registration batch.</p></div><Button type="button" onClick={() => { downloadCsv('bulk-registration-credentials.csv', [['Email', 'Temporary password'], ...credentials.map((credential) => [credential.email, credential.password])]); setCredentials([]) }}>Download credentials CSV</Button></CardContent></Card>}
    <footer className="border-t border-slate-200 pt-5 text-xs leading-5 text-slate-500">{totalRecords === 0 ? 'Add at least one person to prepare a registration batch.' : `${totalRecords} ${totalRecords === 1 ? 'person' : 'people'} will be validated and registered together.`}</footer>
  </main></DashboardLayout>
}
