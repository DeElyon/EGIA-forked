'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Loader2, ShieldAlert } from 'lucide-react'

export default function LockWalletPage() {
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading')
  const [message, setMessage] = useState('Verifying your secure wallet lock link…')

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token')
    if (!token) {
      setMessage('This wallet lock link is missing or invalid.')
      setStatus('error')
      return
    }

    void fetch('/api/v1/wallet/lock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    }).then(async (response) => {
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error || 'Wallet could not be locked.')
      setMessage('Your wallet is locked. No funds can be withdrawn until you unlock it.')
      setStatus('success')
    }).catch((error: unknown) => {
      setMessage(error instanceof Error ? error.message : 'Wallet could not be locked.')
      setStatus('error')
    })
  }, [])

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 text-slate-900 dark:bg-slate-950 dark:text-white">
      <section className="w-full max-w-md space-y-5 rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl dark:border-slate-800 dark:bg-slate-900">
        {status === 'loading' ? <Loader2 className="mx-auto size-12 animate-spin text-indigo-600" /> : status === 'success' ? <CheckCircle2 className="mx-auto size-12 text-emerald-600" /> : <ShieldAlert className="mx-auto size-12 text-rose-600" />}
        <h1 className="text-2xl font-bold">Wallet security</h1>
        <p role={status === 'error' ? 'alert' : 'status'} className="text-sm leading-6 text-slate-600 dark:text-slate-300">{message}</p>
        {status !== 'loading' && (
          <Link href="/auth/signin" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-indigo-700 px-5 text-sm font-semibold text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500">
            Return to sign in
          </Link>
        )}
      </section>
    </main>
  )
}
