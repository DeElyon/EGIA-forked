'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Shield, Mail, Lock, Loader2, ArrowRight, GraduationCap, Eye, EyeOff, Crown, UserCheck } from 'lucide-react'
import { signInAction, activateIdentityAction } from './actions'
import { RolePickerModal } from '@/components/auth/RolePickerModal'
import { LoginContext, UserIdentity } from '@/lib/auth/resolveIdentities'
import { toast } from 'sonner'
import { ThemeToggle } from '@/components/ThemeToggle'

export default function SignInPage() {
  const router = useRouter()
  const [loginMode, setLoginMode] = useState<'standard' | 'superadmin'>('standard')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [lockedUntil, setLockedUntil] = useState<number | null>(null)
  const [lockedIdentifier, setLockedIdentifier] = useState('')
  const [clockNow, setClockNow] = useState(() => Date.now())
  const remainingSeconds = lockedUntil ? Math.max(0, Math.ceil((lockedUntil - clockNow) / 1000)) : 0
  const isAccountLocked = remainingSeconds > 0 && lockedIdentifier === email.trim().toLowerCase()

  useEffect(() => {
    if (!lockedUntil) return
    const interval = window.setInterval(() => {
      const currentTime = Date.now()
      setClockNow(currentTime)
      if (currentTime >= lockedUntil) {
        setLockedUntil(null)
        setLockedIdentifier('')
        setError('')
      }
    }, 1000)
    return () => window.clearInterval(interval)
  }, [lockedUntil])

  // Multi-identity resolution modal state
  const [loginContext, setLoginContext] = useState<LoginContext | null>(null)
  const [isModalOpen, setIsModalOpen] = useState(false)

  const handleModeSwitch = (mode: 'standard' | 'superadmin') => {
    setLoginMode(mode)
    setError('')
    setLockedUntil(null)
    setLockedIdentifier('')
    setEmail('')
    setPassword('')
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const targetEmail = email.trim()
    const targetPassword = password

    if (!targetEmail || !targetPassword) {
      setError('Please provide both your account identifier and password.')
      return
    }

    setLoading(true)
    setError('')
    setLockedUntil(null)
    setLockedIdentifier('')

    try {
      const res = await signInAction(targetEmail, targetPassword, loginMode)

      if (res.success && 'mustChangePassword' in res && res.mustChangePassword) {
        window.location.href = '/auth/change-password'
        return
      }

      if (res.success && 'redirectTo' in res && res.redirectTo === '/registration-waiting-room') {
        window.location.href = res.redirectTo
        return
      }

      if (!res.success || !res.context) {
        setError(res.error || 'Authentication failed. Please verify your credentials.')
        const lockExpiry = 'lockedUntil' in res && res.lockedUntil ? new Date(res.lockedUntil).getTime() : null
        setLockedUntil(lockExpiry)
        setLockedIdentifier(lockExpiry ? targetEmail.toLowerCase() : '')
        setLoading(false)
        return
      }

      const { identities, lastIdentityId } = res.context
      const superAdminIdentity = identities.find((i) => i.role === 'SUPER_ADMIN')

      // If Super Admin identity was authenticated, activate Super Admin identity & direct immediately to Super Admin Dashboard
      if (superAdminIdentity) {
        const superAdminActivateRes = await activateIdentityAction(superAdminIdentity.id, rememberMe)
        if (!superAdminActivateRes.success) {
          setError(superAdminActivateRes.error || 'Unable to activate your Super Admin identity.')
          setLoading(false)
          return
        }
        toast.success('Welcome Super Admin! Direct access granted.')
        window.location.href = superAdminActivateRes.redirectTo || res.redirectTo || '/dashboard/super-admin/overview'
        return
      }

      // Scenario A: Single identity -> Instant direct navigation without modal
      if (identities.length === 1) {
        const singleIdentity = identities[0]
        const activateRes = await activateIdentityAction(singleIdentity.id, rememberMe)
        if (activateRes.success && activateRes.redirectTo) {
          toast.success('Welcome back to EL LEARNERS APP')
          window.location.href = activateRes.redirectTo
          return
        } else {
          setError(activateRes.error || 'Unable to activate your account identity.')
          setLoading(false)
          return
        }
      }

      // Scenario B: Remembered identity match -> Instant navigation if lastIdentityId is stored
      if (rememberMe && lastIdentityId) {
        const rememberedIdentity = identities.find((i) => i.id === lastIdentityId)
        if (rememberedIdentity) {
          const activateRes = await activateIdentityAction(rememberedIdentity.id, true)
          if (activateRes.success && activateRes.redirectTo) {
            toast.success('Welcome back to EL LEARNERS APP')
            router.push(activateRes.redirectTo)
            return
          } else {
            setError(activateRes.error || 'Unable to activate your saved identity.')
            setLoading(false)
            return
          }
        }
      }

      // Scenario C: Multiple identities -> Open RolePickerModal
      setLoginContext(res.context)
      setIsModalOpen(true)
      setLoading(false)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'An error occurred during authentication.')
      setLoading(false)
    }
  }

  const handleSelectIdentity = async (identity: UserIdentity, remember: boolean) => {
    setLoading(true)
    try {
      const res = await activateIdentityAction(identity.id, remember)
      if (res.success && res.redirectTo) {
        toast.success('Welcome back to EL LEARNERS APP')
        setIsModalOpen(false)
        router.push(res.redirectTo)
      } else {
        setError(res.error || 'Failed to activate selected identity.')
        setLoading(false)
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'An error occurred while activating your identity.')
      setLoading(false)
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_top,_#eef2ff,_#f8fafc_48%,_#f1f5f9)] px-4 py-10 text-slate-900 dark:bg-[radial-gradient(ellipse_at_top,_#172554,_#020617_52%,_#020617)] dark:text-slate-100 sm:px-6">
      {/* Background Decor */}
      <div aria-hidden="true" className="pointer-events-none absolute -top-40 left-1/2 size-[32rem] -translate-x-1/2 rounded-full bg-indigo-300/30 blur-[140px] dark:bg-indigo-500/15" />
      <div className="absolute right-4 top-4 z-20 sm:right-6 sm:top-6">
        <ThemeToggle />
      </div>

      <div className="relative z-10 w-full max-w-md space-y-6">
        {/* Header */}
        <div className="space-y-3 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-white/80 px-3.5 py-2 text-xs font-bold uppercase tracking-[0.14em] text-indigo-800 shadow-sm dark:border-indigo-400/20 dark:bg-slate-900/80 dark:text-indigo-200">
            <GraduationCap className="w-4 h-4" />
            <span>EL LEARNERS APP</span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            {loginMode === 'superadmin' ? 'Super Admin Portal' : 'Welcome Back'}
          </h1>
          <p className="mx-auto max-w-sm text-sm leading-6 text-slate-600 dark:text-slate-300">
            {loginMode === 'superadmin'
              ? 'Secure easy login for Global Platform Administrators.'
              : 'Sign in using Email Address, Staff ID (Teacher), or Admission Number (Student).'}
          </p>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-2 gap-1 rounded-2xl border border-slate-200 bg-white/85 p-1.5 shadow-lg shadow-slate-900/5 dark:border-slate-700 dark:bg-slate-900/85 dark:shadow-black/20" role="group" aria-label="Choose sign-in portal">
          <button
            type="button"
            onClick={() => handleModeSwitch('standard')}
            aria-pressed={loginMode === 'standard'}
            className={`flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition-all ${
              loginMode === 'standard'
                ? 'bg-indigo-700 text-white shadow-sm'
                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
            }`}
          >
            <UserCheck className="w-4 h-4" />
            <span>Standard Sign In</span>
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('superadmin')}
            aria-pressed={loginMode === 'superadmin'}
            className={`flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition-all ${
              loginMode === 'superadmin'
                ? 'bg-indigo-700 text-white shadow-sm'
                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
            }`}
          >
            <Crown className="w-4 h-4 text-amber-400" />
            <span>Super Admin</span>
          </button>
        </div>

        {/* Card Form */}
        <Card className="overflow-hidden rounded-3xl border border-slate-200 bg-white/95 shadow-2xl shadow-slate-900/10 backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900/95 dark:shadow-black/30">
          <CardContent className="space-y-6 p-5 sm:p-8">
            {isAccountLocked && (
              <div role="alert" aria-live="assertive" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
                <div className="flex items-start gap-3">
                  <Shield className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-300" />
                  <div>
                    <p className="font-semibold">Account temporarily locked</p>
                    <p className="mt-1 text-sm leading-6">Too many incorrect password attempts. Sign-in will be available in:</p>
                    <p className="mt-2 font-mono text-2xl font-bold tabular-nums" aria-live="off">
                      {String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:{String(remainingSeconds % 60).padStart(2, '0')}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {error && !isAccountLocked && !lockedUntil && (
              <div role="alert" aria-live="polite" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
                <Shield className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-300" />
                <span>{error}</span>
              </div>
            )}

            {loginMode === 'superadmin' && (
              <div className="flex items-start gap-3 rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm leading-6 text-violet-900 dark:border-violet-900 dark:bg-violet-950/40 dark:text-violet-200">
                <Crown className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>Super Admin Mode Active: Authenticate with password to access system controls.</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="email" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {loginMode === 'superadmin' ? 'Super Admin Email' : 'Email, Staff ID, or Admission Number'}
                </Label>
                <div className="relative">
                  <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 w-4 h-4" />
                  <Input
                    id="email"
                    type="text"
                    autoComplete="username"
                    inputMode="email"
                    placeholder={
                      loginMode === 'superadmin'
                        ? 'Super admin email address'
                        : 'Enter your email, staff ID, or admission number'
                    }
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    aria-describedby="email-hint"
                    className="h-12 rounded-xl border-slate-300 bg-white pl-11 text-sm font-medium text-slate-900 placeholder:text-slate-500 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                </div>
                <p id="email-hint" className="pl-1 text-xs leading-5 text-slate-600 dark:text-slate-400">
                  {loginMode === 'superadmin'
                    ? 'Enter your registered Super Admin email account.'
                    : 'Use your registered school email address, staff code, or admission number.'}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <Label htmlFor="password" className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Password
                  </Label>
                  <Link
                    href="/auth/forgot-password"
                    className="text-sm font-semibold text-indigo-700 underline-offset-4 hover:underline hover:text-indigo-900 dark:text-indigo-300 dark:hover:text-indigo-200"
                  >
                    Forgot Password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 w-4 h-4" />
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="••••••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="h-12 rounded-xl border-slate-300 bg-white pl-11 pr-11 text-sm font-medium text-slate-900 placeholder:text-slate-500 focus-visible:ring-indigo-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-600 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 dark:text-slate-400 dark:hover:text-white"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <input
                  type="checkbox"
                  id="remember"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="size-4 rounded border-slate-400 bg-white text-indigo-700 focus:ring-indigo-600 dark:border-slate-600 dark:bg-slate-950"
                />
                <label htmlFor="remember" className="cursor-pointer select-none text-sm text-slate-700 dark:text-slate-300">
                  Use this portal automatically next time
                </label>
              </div>

              <Button
                type="submit"
                disabled={loading || isAccountLocked}
                className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold tracking-wide text-white shadow-lg transition-all focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-900 ${
                  loginMode === 'superadmin'
                    ? 'bg-indigo-800 hover:bg-indigo-900 shadow-indigo-900/20'
                    : 'bg-indigo-800 hover:bg-indigo-900 shadow-indigo-900/20'
                }`}
              >
                {isAccountLocked ? (
                  <span>TRY AGAIN IN {String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:{String(remainingSeconds % 60).padStart(2, '0')}</span>
                ) : loading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>AUTHENTICATING...</span>
                  </>
                ) : (
                  <>
                    <span>{loginMode === 'superadmin' ? 'SUPER ADMIN SIGN IN' : 'SIGN IN'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </Button>
            </form>

            {/* Registration Navigation Links */}
            <div className="space-y-4 border-t border-slate-200 pt-5 text-center dark:border-slate-700">
              <p className="text-sm text-slate-700 dark:text-slate-300">
                Don't have a User Account?{' '}
                <Link
                  href="/auth/signup"
                  className="font-semibold text-indigo-700 underline underline-offset-4 hover:text-indigo-900 dark:text-indigo-300 dark:hover:text-indigo-200"
                >
                  Create User Account
                </Link>
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                Don't have a School Account?{' '}
                <Link
                  href="/school-registration"
                  className="font-semibold text-emerald-700 underline underline-offset-4 hover:text-emerald-900 dark:text-emerald-300 dark:hover:text-emerald-200"
                >
                  Create School Account
                </Link>
              </p>
              <div className="flex justify-center gap-4 pt-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                <Link href="/terms" className="transition-colors hover:text-slate-900 dark:hover:text-white">
                  Terms & Conditions
                </Link>
                <span>•</span>
                <Link href="/privacy" className="transition-colors hover:text-slate-900 dark:hover:text-white">
                  Privacy Policy
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Footer info */}
        <div className="text-center text-xs text-slate-600 dark:text-slate-400">
          <p>© 2026 EL LEARNERS APP</p>
        </div>
      </div>

      {/* Role Picker Modal for multi-identity accounts */}
      {loginContext && (
        <RolePickerModal
          isOpen={isModalOpen}
          context={loginContext}
          onSelectIdentity={handleSelectIdentity}
        />
      )}
    </main>
  )
}
