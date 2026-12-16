'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, LoaderCircle, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { getMySchoolDeletionRequestAction, requestSchoolAccountDeletionAction } from '@/app/actions/super-admin'

type RequestState = { id: string; schoolName: string; status: string; reason: string; failureReason: string | null } | null

export function SchoolDeletionRequest() {
  const [state, setState] = useState<RequestState>(null)
  const [schoolName, setSchoolName] = useState('')
  const [reason, setReason] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  useEffect(() => { getMySchoolDeletionRequestAction().then((request) => setState(request as RequestState)).catch(() => undefined).finally(() => setLoading(false)) }, [])

  const submit = async () => {
    if (!confirm('This will lock the entire school while Super Admin reviews the request. Continue?')) return
    setSubmitting(true)
    try {
      const result = await requestSchoolAccountDeletionAction(schoolName, reason)
      setState({ id: result.requestId, schoolName, status: 'PENDING', reason, failureReason: null })
      toast.success('Deletion request sent to Super Admin.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Request could not be sent.') }
    finally { setSubmitting(false) }
  }

  return <section className="rounded-2xl border border-rose-200 bg-rose-50 p-5 sm:p-6">
    <div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 size-5 shrink-0 text-rose-700" /><div><h2 className="font-bold text-rose-950">Close this school account</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-rose-900">This stops portal access while Super Admin reviews your request. If approved, the school and all linked user accounts and records will be permanently removed.</p></div></div>
    {loading ? <p className="mt-4 text-sm text-rose-800">Checking account status…</p> : state?.status === 'NOT_ALLOWED' ? <p className="mt-4 rounded-xl border border-rose-200 bg-white p-4 text-sm text-slate-700">Only the Primary Administrator can request school account deletion.</p> : state ? <div className="mt-4 rounded-xl border border-rose-200 bg-white p-4"><p className="text-sm font-bold text-slate-900">Request {state.status.toLowerCase()}</p><p className="mt-1 text-sm text-slate-700">Reason: {state.reason}</p>{state.failureReason && <p className="mt-2 text-sm text-rose-700">Processing needs attention: {state.failureReason}</p>}</div> : <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <label className="text-sm font-semibold text-slate-800">Type the full school name<input value={schoolName} onChange={(event) => setSchoolName(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-rose-200 bg-white px-3 text-sm" autoComplete="organization" /></label>
      <label className="text-sm font-semibold text-slate-800 sm:col-span-2">Why are you closing this account?<textarea value={reason} onChange={(event) => setReason(event.target.value)} minLength={10} maxLength={2000} rows={3} className="mt-1 w-full rounded-xl border border-rose-200 bg-white p-3 text-sm" placeholder="Please explain the reason (10–2,000 characters)." /></label>
      <button type="button" onClick={() => void submit()} disabled={submitting || !schoolName.trim() || reason.trim().length < 10} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 text-sm font-bold text-white disabled:opacity-50 sm:col-span-2 sm:justify-self-start">{submitting ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}Request account deletion</button>
    </div>}
  </section>
}
