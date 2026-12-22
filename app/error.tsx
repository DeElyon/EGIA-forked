'use client'

import { useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import { AlertTriangle, RefreshCw, Home } from 'lucide-react'
import { Button } from '@/components/ui/button'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    Sentry.captureException(error)
    console.error('Unhandled app error:', { message: error.message, digest: error.digest })
  }, [error])

  return (
    <div className="flex min-h-screen flex-col items-center justify-center space-y-6 bg-slate-950 p-6 text-center text-white">
      <div className="rounded-2xl border border-rose-300/20 bg-rose-400/10 p-4 text-rose-300">
        <AlertTriangle className="h-10 w-10" aria-hidden="true" />
      </div>
      <div className="max-w-md space-y-3">
        <h1 className="text-2xl font-bold">We couldn’t open this page</h1>
        <p className="text-sm leading-6 text-slate-300">Try again. If the problem continues, contact support and include the reference below.</p>
        {error.digest && <p className="text-xs text-slate-400">Reference: {error.digest}</p>}
      </div>

      <div className="flex gap-4">
        <Button
          onClick={() => reset()}
          className="h-11 rounded-lg bg-emerald-700 px-5 font-semibold text-white hover:bg-emerald-800"
        >
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" /> Try again
        </Button>
        <a
          href="/"
          className="inline-flex h-11 items-center justify-center rounded-lg bg-slate-800 px-5 text-sm font-semibold text-white hover:bg-slate-700"
        >
          <Home className="mr-2 h-4 w-4" aria-hidden="true" /> Go home
        </a>
      </div>
    </div>
  )
}
