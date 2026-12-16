'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock3, LoaderCircle, RefreshCw } from 'lucide-react'
import { initializeSchoolRenewalPaymentAction, confirmSchoolRenewalPaymentAction } from '@/app/actions/school'
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription'

type Props = { schoolId: string; schoolName: string; adminEmail: string; dueAt: string; canPay: boolean }

export function SchoolRenewalLock({ schoolId, schoolName, adminEmail, dueAt, canPay }: Props) {
  const [loading, setLoading] = useState(false)
  const [reference, setReference] = useState('')
  const [message, setMessage] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  useEffect(() => {
    const returnReference = new URLSearchParams(window.location.search).get('renewal_reference')
    if (returnReference) setReference(returnReference)
  }, [])
  useRealtimeSubscription('school', (payload) => {
    const row = payload.new as Record<string, unknown>
    if (!row) return
    const due = typeof row.registrationduedate === 'string' ? Date.parse(row.registrationduedate) : 0
    if (row.id === schoolId && row.paymentstatus === 'PAID' && due > Date.now()) window.location.reload()
  }, { filter: `id=eq.${schoolId}` })

  const pay = async () => {
    setLoading(true); setMessage('')
    try {
      const response = await initializeSchoolRenewalPaymentAction(schoolId)
      if (!response.success || !('checkoutUrl' in response) || !('reference' in response)) {
        throw new Error('error' in response ? response.error : 'Renewal checkout could not start.')
      }
      setReference(response.reference)
      window.location.assign(response.checkoutUrl)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Renewal checkout could not start.') }
    finally { setLoading(false) }
  }
  const verify = async () => {
    if (!reference) { setMessage('Start or complete checkout first, then enter the payment reference if you have one.'); return }
    setLoading(true); setMessage('')
    try {
      const response = await confirmSchoolRenewalPaymentAction(reference)
      if (!response.success) throw new Error(response.error || 'Payment is not confirmed yet.')
      setConfirmed(true); setMessage('Payment confirmed. Your school account is being unlocked.');
      window.setTimeout(() => window.location.reload(), 900)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Payment is not confirmed yet.') }
    finally { setLoading(false) }
  }

  return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10 text-white"><section className="w-full max-w-xl rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl sm:p-9">
    <div className={`flex size-12 items-center justify-center rounded-2xl ${confirmed ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>{confirmed ? <CheckCircle2 className="size-6" /> : <AlertTriangle className="size-6" />}</div>
    <h1 className="mt-5 text-2xl font-semibold">School account locked</h1><p className="mt-2 text-sm leading-6 text-slate-300">{schoolName} has an overdue bi-monthly school subscription. School features unlock after Paystack confirms renewal.</p>
    <div className="mt-6 space-y-3 rounded-2xl border border-slate-700 bg-slate-950/60 p-4 text-sm"><div className="flex justify-between gap-4"><span className="text-slate-400">Due date</span><strong>{new Date(dueAt).toLocaleDateString('en-NG', { dateStyle: 'long' })}</strong></div><div className="flex justify-between gap-4"><span className="text-slate-400">School renewal</span><span>₦30,000.00</span></div><div className="flex justify-between gap-4"><span className="text-slate-400">Payment processing</span><span>₦161.25</span></div><div className="flex justify-between gap-4 border-t border-slate-700 pt-3"><strong>Total due</strong><strong className="text-emerald-300">₦30,161.25</strong></div><div className="flex items-center gap-2 pt-1 text-xs text-slate-400"><Clock3 className="size-3.5" />Paid renewals extend access by 60 days.</div></div>
    {adminEmail && <p className="mt-4 break-all text-xs text-slate-400">School administrator: {adminEmail}</p>}
    {message && <p role="status" className="mt-4 rounded-xl border border-slate-700 bg-slate-800 p-3 text-sm text-slate-200">{message}</p>}
    <div className="mt-6 grid gap-3 sm:grid-cols-2">{canPay ? <button type="button" onClick={() => void pay()} disabled={loading} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 font-semibold hover:bg-indigo-400 disabled:opacity-60">{loading ? <LoaderCircle className="size-4 animate-spin" /> : null}Pay ₦30,161.25 with Paystack</button> : <div className="rounded-xl bg-slate-800 p-3 text-sm text-slate-300">Ask your Primary Administrator to renew the school account.</div>}<button type="button" onClick={() => void verify()} disabled={loading || !canPay} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-600 px-4 font-semibold hover:bg-slate-800 disabled:opacity-50"><RefreshCw className="size-4" />Verify payment</button></div>
    {canPay && <p className="mt-4 text-center text-xs text-slate-500">Payment status is verified on the server. This screen remains locked until confirmation.</p>}
  </section></main>
}
