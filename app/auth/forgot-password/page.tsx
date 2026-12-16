'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Loader2, LockKeyhole, Mail, Shield } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ThemeToggle } from '@/components/ThemeToggle'
import {
  requestPasswordResetOtpAction,
  resetPasswordWithGrantAction,
  verifyPasswordResetOtpAction,
} from './actions'

type RecoveryStep = 1 | 2 | 3 | 4

export default function ForgotPasswordPage() {
  const router = useRouter()
  const [step, setStep] = useState<RecoveryStep>(1)
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [resetToken, setResetToken] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const requestCode = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    setNotice('')
    try {
      const result = await requestPasswordResetOtpAction(email)
      if (!result.success) {
        setError(result.error)
        return
      }
      setEmail(email.trim().toLowerCase())
      setNotice(result.message)
      setStep(2)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not request a verification code.')
    } finally {
      setLoading(false)
    }
  }

  const verifyCode = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      const result = await verifyPasswordResetOtpAction(email, otp)
      if (!result.success) {
        setError(result.error)
        return
      }
      setResetToken(result.resetToken)
      setStep(3)
    } catch (verificationError) {
      setError(verificationError instanceof Error ? verificationError.message : 'Could not verify that code.')
    } finally {
      setLoading(false)
    }
  }

  const updatePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    if (password !== confirmation) {
      setError('The passwords do not match.')
      return
    }

    setLoading(true)
    try {
      const result = await resetPasswordWithGrantAction(resetToken, password)
      if (!result.success) {
        setError(result.error)
        return
      }
      setStep(4)
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : 'Password update failed. Request a new code.')
    } finally {
      setLoading(false)
    }
  }

  const titles: Record<RecoveryStep, string> = {
    1: 'Reset your password',
    2: 'Check your email',
    3: 'Choose a new password',
    4: 'Password updated',
  }
  const descriptions: Record<RecoveryStep, string> = {
    1: 'Enter the email address linked to your EL LEARNERS account.',
    2: `Enter the six-digit verification code sent to ${email}.`,
    3: 'Use a new password with at least 12 characters.',
    4: 'If an account matches that email, its password has been updated. You can now sign in.',
  }

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_top,_#eef2ff,_#f8fafc_48%,_#f1f5f9)] px-4 py-10 text-slate-900 dark:bg-[radial-gradient(ellipse_at_top,_#172554,_#020617_52%,_#020617)] dark:text-slate-100 sm:px-6">
      <div aria-hidden="true" className="pointer-events-none absolute -top-40 left-1/2 size-[32rem] -translate-x-1/2 rounded-full bg-indigo-300/30 blur-[140px] dark:bg-indigo-500/15" />
      <div className="absolute right-4 top-4 z-20 sm:right-6 sm:top-6">
        <ThemeToggle />
      </div>

      <div className="relative z-10 w-full max-w-md space-y-6">
        <header className="space-y-3 text-center">
          <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-white/80 px-3.5 py-2 text-xs font-bold uppercase tracking-[0.14em] text-indigo-800 shadow-sm dark:border-indigo-400/20 dark:bg-slate-900/80 dark:text-indigo-200">
            <KeyRound className="size-4" aria-hidden="true" />
            <span>Account recovery</span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{titles[step]}</h1>
          <p className="mx-auto max-w-sm text-sm leading-6 text-slate-600 dark:text-slate-300">{descriptions[step]}</p>
        </header>

        <Card className="overflow-hidden rounded-3xl border border-slate-200 bg-white/95 shadow-2xl shadow-slate-900/10 backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900/95 dark:shadow-black/30">
          <CardContent className="space-y-6 p-5 sm:p-8">
            {error && (
              <div role="alert" aria-live="polite" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
                <Shield className="mt-0.5 size-5 shrink-0 text-rose-600 dark:text-rose-300" />
                <span>{error}</span>
              </div>
            )}
            {notice && step === 2 && (
              <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                {notice}
              </p>
            )}

            {step === 1 && (
              <form onSubmit={requestCode} className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="email" className="font-semibold text-slate-800 dark:text-slate-200">Email address</Label>
                  <div className="relative">
                    <Mail className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                    <Input
                      id="email"
                      type="email"
                      autoComplete="email"
                      maxLength={254}
                      placeholder="you@school.edu"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      required
                      className="h-12 rounded-xl border-slate-300 bg-white pl-11 text-slate-900 placeholder:text-slate-500 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500"
                    />
                  </div>
                </div>
                <Button type="submit" disabled={loading} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-800 text-sm font-bold text-white hover:bg-indigo-900 dark:bg-indigo-600 dark:hover:bg-indigo-500">
                  {loading ? <><Loader2 className="size-5 animate-spin" /> Sending code…</> : <>Send verification code <ArrowRight className="size-4" /></>}
                </Button>
              </form>
            )}

            {step === 2 && (
              <form onSubmit={verifyCode} className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="otp" className="font-semibold text-slate-800 dark:text-slate-200">Six-digit code</Label>
                  <Input
                    id="otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    placeholder="000000"
                    value={otp}
                    onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                    className="h-12 rounded-xl border-slate-300 bg-white text-center font-mono text-lg tracking-[0.4em] text-slate-900 placeholder:text-slate-400 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <Button type="submit" disabled={loading} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-800 text-sm font-bold text-white hover:bg-indigo-900 dark:bg-indigo-600 dark:hover:bg-indigo-500">
                  {loading ? <><Loader2 className="size-5 animate-spin" /> Verifying…</> : <>Verify code <ArrowRight className="size-4" /></>}
                </Button>
                <button type="button" onClick={() => { setStep(1); setOtp(''); setError('') }} className="w-full text-sm font-semibold text-indigo-700 hover:underline dark:text-indigo-300">
                  Use a different email address
                </button>
              </form>
            )}

            {step === 3 && (
              <form onSubmit={updatePassword} className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="new-password" className="font-semibold text-slate-800 dark:text-slate-200">New password</Label>
                  <div className="relative">
                    <LockKeyhole className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                    <Input id="new-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} className="h-12 rounded-xl border-slate-300 bg-white pl-11 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm-password" className="font-semibold text-slate-800 dark:text-slate-200">Confirm new password</Label>
                  <Input id="confirm-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="h-12 rounded-xl border-slate-300 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
                </div>
                <Button type="submit" disabled={loading} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-indigo-800 text-sm font-bold text-white hover:bg-indigo-900 dark:bg-indigo-600 dark:hover:bg-indigo-500">
                  {loading ? <><Loader2 className="size-5 animate-spin" /> Updating password…</> : <>Update password <CheckCircle2 className="size-4" /></>}
                </Button>
              </form>
            )}

            {step === 4 && (
              <div className="space-y-5 text-center">
                <CheckCircle2 className="mx-auto size-14 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <Button onClick={() => router.push('/auth/signin')} className="w-full rounded-xl bg-indigo-800 text-white hover:bg-indigo-900 dark:bg-indigo-600 dark:hover:bg-indigo-500">
                  Return to sign in
                </Button>
              </div>
            )}

            {step < 4 && (
              <div className="border-t border-slate-200 pt-4 text-center dark:border-slate-700">
                <Link href="/auth/signin" className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-indigo-700 dark:text-slate-300 dark:hover:text-indigo-300">
                  <ArrowLeft className="size-4" /> Back to sign in
                </Link>
              </div>
            )}
          </CardContent>
        </Card>

        <p className="text-center text-xs text-slate-500 dark:text-slate-400">© 2026 EL LEARNERS APP</p>
      </div>
    </main>
  )
}
