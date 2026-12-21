'use client'

import Image from 'next/image'
import { CheckCircle2, Loader2 } from 'lucide-react'

type AppStatus = 'account' | 'payment' | 'withdrawal' | 'success'

const statusCopy: Record<AppStatus, { title: string; message: string }> = {
  account: {
    title: 'Your account is being created',
    message: 'Setting up your profile and school connection. This may take a moment.',
  },
  payment: {
    title: 'Payment processing',
    message: 'Please wait while we securely confirm your payment.',
  },
  withdrawal: {
    title: 'Withdrawal processing',
    message: 'Sending your withdrawal request securely.',
  },
  success: {
    title: 'Payment successful',
    message: 'Your request was successful. Redirecting shortly...',
  },
}

export function AppStatusOverlay({
  status,
  title,
  message,
  open = true,
}: {
  status: AppStatus
  title?: string
  message?: string
  open?: boolean
}) {
  if (!open) return null
  const copy = statusCopy[status]
  const isSuccess = status === 'success'

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/75 p-4 backdrop-blur-md" role="status" aria-live="polite">
      <div className="w-full max-w-sm rounded-[2rem] border border-orange-200/40 bg-white p-7 text-center shadow-2xl dark:border-orange-500/20 dark:bg-slate-950">
        <div className="relative mx-auto h-28 w-28">
          <div className={`absolute inset-0 rounded-full border-4 border-orange-200 dark:border-orange-900 ${isSuccess ? 'border-t-emerald-600 dark:border-t-emerald-400' : 'animate-spin border-t-orange-600 dark:border-t-orange-400'}`} />
          <div className="absolute inset-3 rounded-full bg-orange-50 dark:bg-orange-950/40">
            <Image src="/logo.png" alt="EL LEARNERS APP" width={96} height={96} className="h-full w-full object-contain p-2" priority />
          </div>
          {isSuccess && (
            <span className="absolute -right-2 -top-2 grid h-11 w-11 place-items-center rounded-full bg-emerald-600 text-white shadow-lg animate-in zoom-in duration-300">
              <CheckCircle2 className="h-7 w-7" />
            </span>
          )}
        </div>
        <div className="mt-6">
          <h2 className="text-xl font-black text-slate-950 dark:text-white">{title || copy.title}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{message || copy.message}</p>
        </div>
        <div className={`mt-5 flex items-center justify-center gap-2 text-xs font-semibold ${isSuccess ? 'text-emerald-700 dark:text-emerald-300' : 'text-orange-700 dark:text-orange-300'}`}>
          {isSuccess
            ? 'Done. Redirecting shortly.'
            : <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Please keep this page open</>}
        </div>
      </div>
    </div>
  )
}
