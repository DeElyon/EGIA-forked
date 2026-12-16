'use client'

import { useState } from 'react'
import { registerSchoolsInBulk } from '@/app/actions/school-bulk-registration'

const CLASSES = ['Primary 3', 'Primary 4', 'Primary 5', 'Primary 6', 'JSS1', 'JSS2', 'JSS3', 'SSS1', 'SSS2', 'SSS3']
type SchoolRow = { name: string; location: string; adminName: string; adminPhone: string; adminEmail: string; adminGender: string; adminLevel: string; proofOfAddressType: string; proofOfAddressFileUrl: string; allowParents: boolean; logoUrl: string; logoPath: string; registeredClasses: string[] }
const blank = (): SchoolRow => ({ name: '', location: '', adminName: '', adminPhone: '', adminEmail: '', adminGender: 'Male', adminLevel: 'PRIMARY_ADMIN', proofOfAddressType: 'ELECTRICITY_BILL', proofOfAddressFileUrl: '', allowParents: true, logoUrl: '', logoPath: '', registeredClasses: [...CLASSES] })

export function BulkSchoolRegistration() {
  const [rows, setRows] = useState<SchoolRow[]>([blank()])
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Array<{ name: string; code: string; adminEmail: string; password: string }> | null>(null)
  const update = (index: number, key: keyof SchoolRow, value: unknown) => setRows((current) => current.map((row, i) => i === index ? { ...row, [key]: value } : row))
  const submit = async () => {
    setBusy(true)
    try { const response = await registerSchoolsInBulk(rows); setResult(response.schools); setRows([blank()]) }
    catch (error) { alert(error instanceof Error ? error.message : 'School registration failed.') }
    finally { setBusy(false) }
  }

  return <main className="mx-auto max-w-5xl space-y-6 p-5 sm:p-8">
    <header><h1 className="text-3xl font-bold">Bulk school registration</h1><p className="mt-2 text-sm text-slate-600">Add up to 100 schools using the same profile, administrator, class, and document fields as school registration. Each administrator receives the temporary password <strong>default123</strong> and must change it on first sign in.</p></header>
    {rows.map((row, index) => <section key={index} className="space-y-4 rounded-2xl border bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between"><h2 className="font-semibold">School {index + 1}</h2>{rows.length > 1 && <button type="button" className="text-sm text-rose-700" onClick={() => setRows((current) => current.filter((_, i) => i !== index))}>Remove</button>}</div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm">School name<input className="mt-1 w-full rounded-lg border p-2.5" required value={row.name} onChange={(e) => update(index, 'name', e.target.value)} /></label>
        <label className="text-sm">School location / address<input className="mt-1 w-full rounded-lg border p-2.5" required value={row.location} onChange={(e) => update(index, 'location', e.target.value)} /></label>
        <label className="text-sm">Administrator full name<input className="mt-1 w-full rounded-lg border p-2.5" required value={row.adminName} onChange={(e) => update(index, 'adminName', e.target.value)} /></label>
        <label className="text-sm">Administrator phone<input className="mt-1 w-full rounded-lg border p-2.5" required value={row.adminPhone} onChange={(e) => update(index, 'adminPhone', e.target.value)} /></label>
        <label className="text-sm">Administrator email<input type="email" className="mt-1 w-full rounded-lg border p-2.5" required value={row.adminEmail} onChange={(e) => update(index, 'adminEmail', e.target.value)} /></label>
        <label className="text-sm">Administrator gender<select className="mt-1 w-full rounded-lg border p-2.5" value={row.adminGender} onChange={(e) => update(index, 'adminGender', e.target.value)}><option>Male</option><option>Female</option></select></label>
        <label className="text-sm">Administrator level<select className="mt-1 w-full rounded-lg border p-2.5" value={row.adminLevel} onChange={(e) => update(index, 'adminLevel', e.target.value)}><option value="PRIMARY_ADMIN">Primary Administrator</option></select></label>
        <label className="text-sm">Proof of address type<select className="mt-1 w-full rounded-lg border p-2.5" value={row.proofOfAddressType} onChange={(e) => update(index, 'proofOfAddressType', e.target.value)}>{['ELECTRICITY_BILL', 'WATER_BILL', 'TENANCY_AGREEMENT', 'OTHER'].map((v) => <option key={v} value={v}>{v.replaceAll('_', ' ')}</option>)}</select></label>
        <label className="text-sm">Proof of address file URL<input type="url" className="mt-1 w-full rounded-lg border p-2.5" value={row.proofOfAddressFileUrl} onChange={(e) => update(index, 'proofOfAddressFileUrl', e.target.value)} /></label>
        <label className="text-sm">School logo URL<input type="url" className="mt-1 w-full rounded-lg border p-2.5" value={row.logoUrl} onChange={(e) => update(index, 'logoUrl', e.target.value)} /></label>
        <label className="text-sm">School logo path<input className="mt-1 w-full rounded-lg border p-2.5" value={row.logoPath} onChange={(e) => update(index, 'logoPath', e.target.value)} /></label>
      </div>
      <fieldset><legend className="mb-2 text-sm font-medium">Registered classes</legend><div className="flex flex-wrap gap-3">{CLASSES.map((value) => <label key={value} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={row.registeredClasses.includes(value)} onChange={(e) => update(index, 'registeredClasses', e.target.checked ? [...row.registeredClasses, value] : row.registeredClasses.filter((c) => c !== value))} />{value}</label>)}</div></fieldset>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={row.allowParents} onChange={(e) => update(index, 'allowParents', e.target.checked)} />Allow parent registration</label>
    </section>)}
    <div className="flex flex-wrap gap-3"><button type="button" disabled={rows.length >= 100} onClick={() => setRows((current) => [...current, blank()])} className="rounded-lg border px-4 py-2.5 text-sm font-semibold">Add another school</button><button type="button" disabled={busy} onClick={() => void submit()} className="rounded-lg bg-indigo-700 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Registering…' : `Register ${rows.length} school${rows.length === 1 ? '' : 's'}`}</button></div>
    {result && <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5"><h2 className="font-semibold text-emerald-900">Schools registered</h2><p className="mt-1 text-sm">Save and share these credentials securely. Administrators must change the temporary password on first sign in.</p><div className="mt-3 space-y-2">{result.map((item) => <p key={item.code} className="rounded-lg bg-white p-3 text-sm"><strong>{item.name}</strong> · Code: {item.code} · Admin: {item.adminEmail} · Temporary password: {item.password}</p>)}</div></section>}
  </main>
}
