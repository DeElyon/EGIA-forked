'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { changeTemporaryPasswordAction } from './actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Loader2, LockKeyhole } from 'lucide-react'

export default function ChangeTemporaryPasswordPage() {
  const router = useRouter()
  const [currentPassword, setCurrentPassword] = useState('')
  const [firstName, setFirstName] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let active = true
    void fetch('/api/v1/auth/me', { cache: 'no-store' })
      .then((response) => response.ok ? response.json() as Promise<{ firstName?: string }> : null)
      .then((profile) => { if (active && profile?.firstName) setFirstName(profile.firstName) })
      .catch(() => undefined)
    return () => { active = false }
  }, [])

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    if (password !== confirmation) {
      setError('The passwords do not match.')
      return
    }
    setLoading(true)
    try {
      const result = await changeTemporaryPasswordAction(currentPassword, password)
      if (!result.success) {
        setError(result.error)
        return
      }
      router.replace('/dashboard-redirect')
      router.refresh()
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Password update failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10 text-white">
      <Card className="w-full max-w-lg border-slate-700 bg-slate-900 text-white">
        <CardHeader className="space-y-3">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-blue-500/15 text-blue-300">
            <LockKeyhole className="size-6" />
          </div>
          <CardTitle className="text-2xl">Set a new password</CardTitle>
          <p className="text-sm leading-6 text-slate-300">
            Welcome to EL LEARNERS{firstName ? `, ${firstName}` : ''}. You must set a new password to continue. Use at least 8 characters with an uppercase letter, a lowercase letter, and a number.
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="current-password">Current password</Label>
              <Input id="current-password" type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">New password</Label>
              <Input id="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} />
              <ul className="space-y-1 text-xs text-slate-300" aria-live="polite">
                <li>{password.length >= 8 ? '✓' : '○'} At least 8 characters</li>
                <li>{/[A-Z]/.test(password) ? '✓' : '○'} One uppercase letter</li>
                <li>{/[a-z]/.test(password) ? '✓' : '○'} One lowercase letter</li>
                <li>{/[0-9]/.test(password) ? '✓' : '○'} One number</li>
                <li>{password !== 'default123' ? '✓' : '○'} Different from default123</li>
              </ul>
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirm new password</Label>
              <Input id="confirm-password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
            </div>
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <><Loader2 className="mr-2 size-4 animate-spin" />Updating password…</> : 'Save new password'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
