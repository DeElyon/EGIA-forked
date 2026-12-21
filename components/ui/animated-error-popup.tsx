'use client'

import React, { useEffect, useId, useRef } from 'react'
import { AlertTriangle, RefreshCw, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface AnimatedErrorPopupProps {
  title?: string
  message: string
  onRetry?: () => void
  onClose?: () => void
}

export function AnimatedErrorPopup({
  title = 'An Error Occurred',
  message,
  onRetry,
  onClose,
}: AnimatedErrorPopupProps) {
  const titleId = useId()
  const messageId = useId()
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )
    const initialFocus = closeButtonRef.current || focusable?.[0] || dialogRef.current
    initialFocus?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && onClose) {
        onClose()
        return
      }
      if (event.key !== 'Tab' || !focusable?.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm animate-in fade-in duration-150">
      <div ref={dialogRef} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={messageId} className="relative w-full max-w-md space-y-5 overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-150">
        <div className="flex items-start gap-4">
          <div className="shrink-0 rounded-xl bg-rose-50 p-3 text-rose-700">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <h3 id={titleId} className="text-lg font-bold text-slate-950">{title}</h3>
            <p id={messageId} className="text-sm leading-6 text-slate-600">{message}</p>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          {onClose && (
            <Button
              ref={closeButtonRef}
              type="button"
              variant="outline"
              onClick={onClose}
              className="min-h-10 rounded-lg border-slate-200 font-semibold text-slate-700 hover:bg-slate-50"
            >
              <XCircle className="mr-1.5 h-4 w-4" aria-hidden="true" /> Close
            </Button>
          )}
          {onRetry && (
            <Button
              ref={onClose ? undefined : closeButtonRef}
              type="button"
              onClick={onRetry}
              className="min-h-10 rounded-lg bg-rose-700 font-semibold text-white hover:bg-rose-800"
            >
              <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" /> Try again
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
