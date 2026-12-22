'use client'

import { useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import { AlertTriangle, RefreshCw } from 'lucide-react'

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    Sentry.captureException(error)
    console.error('Unhandled root application error:', { message: error.message, digest: error.digest })
  }, [error])

  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-center font-sans text-white">
        <div className="max-w-md space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-7 shadow-2xl">
          <div className="inline-block rounded-2xl border border-rose-300/20 bg-rose-400/10 p-4 text-rose-300">
            <AlertTriangle className="mx-auto h-10 w-10" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold">EL Learners is temporarily unavailable</h1>
          <p className="text-sm leading-6 text-slate-300">Try loading the app again. If the problem continues, contact support and include this reference.</p>
          {error.digest && <p className="text-xs text-slate-400">Reference: {error.digest}</p>}
          <button
            onClick={() => reset()}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
          </button>
        </div>
      </body>
    </html>
  )
}
