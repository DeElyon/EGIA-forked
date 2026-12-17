'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Download, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { QRCodeSVG } from '@/components/ui/qr-code'
import { downloadSchoolFlyer } from '@/lib/flyers/download-school-flyer'

type ReferralOption = {
  label: string
  href: string
  code: string
  reward: number
}

type ReferredPerson = {
  id: string
  kind: 'School' | 'User'
  name: string
  amount: string
  registeredAt: string
}

export function ReferralSharePanel({
  schoolName,
  schoolCode,
  schoolLogoUrl,
  schoolReferralCode,
  memberReferralCode,
  paidRewards,
  pendingRewards,
  successfulReferrals,
  referredPeople,
}: {
  schoolName: string
  schoolCode: string
  schoolLogoUrl?: string | null
  schoolReferralCode?: string
  memberReferralCode?: string
  paidRewards: string
  pendingRewards: string
  successfulReferrals: number
  referredPeople: ReferredPerson[]
}) {
  const [kind, setKind] = useState('school')
  const [shareUrl, setShareUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const flyerRef = useRef<HTMLDivElement>(null)

  const options: ReferralOption[] = schoolReferralCode
    ? [{
      label: 'Invite a school',
      href: '/school-registration',
      code: schoolReferralCode,
      reward: 10_000,
    }]
    : memberReferralCode
      ? [
        { label: 'Student / pupil', href: '/auth/signup/student-registration', code: memberReferralCode, reward: 500 },
        { label: 'Parent', href: '/auth/signup/parent', code: memberReferralCode, reward: 500 },
        { label: 'Teacher', href: '/auth/signup/teacher', code: memberReferralCode, reward: 500 },
      ]
      : []
  const selected = options.find((option) => option.label === kind) || options[0]

  useEffect(() => {
    if (!selected) {
      setShareUrl('')
      return
    }
    const url = new URL(selected.href, window.location.origin)
    url.searchParams.set('referralCode', selected.code)
    if (memberReferralCode) url.searchParams.set('schoolCode', schoolCode)
    setShareUrl(url.toString())
  }, [memberReferralCode, schoolCode, selected])

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
      toast.success(`${label} copied`)
    } catch {
      toast.error('Clipboard access is unavailable. Copy the text manually.')
    }
  }

  async function share() {
    if (!selected || !shareUrl) return
    if (!navigator.share) {
      await copy(shareUrl, 'Referral link')
      return
    }
    try {
      await navigator.share({
        title: `Join EL LEARNERS${schoolName ? ` with ${schoolName}` : ''}`,
        text: `Register with referral code ${selected.code}.`,
        url: shareUrl,
      })
    } catch (error) {
      if (error instanceof Error && error.name !== 'AbortError') toast.error('The share menu could not be opened.')
    }
  }

  async function downloadFlyer() {
    const svg = flyerRef.current?.querySelector('svg')
    if (!svg || !selected || !shareUrl) {
      toast.error('The referral flyer is not ready yet.')
      return
    }
    try {
      await downloadSchoolFlyer({
        schoolName,
        schoolLogoUrl,
        qrSvg: svg,
        title: selected.label === 'Invite a school'
          ? 'Grow your school network'
          : `Join ${schoolName}`,
        subtitle: selected.label === 'Invite a school'
          ? 'Invite another school to EL LEARNERS'
          : 'Register through',
        codeLabel: 'Referral code',
        code: selected.code,
        detail: `Earn ₦${selected.reward.toLocaleString('en-NG')} after a successful registration.`,
        filename: `el-learners-referral-${selected.code.toLowerCase()}.png`,
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The referral flyer could not be saved.')
    }
  }

  if (!selected) return null

  return (
    <div className="space-y-6">
    <section className="grid gap-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8 lg:grid-cols-[minmax(0,1fr)_220px]">
      <div className="space-y-5">
        <div>
          <p className="text-sm font-semibold text-emerald-800">Referrals</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">Invite someone to EL LEARNERS</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
            Your reward is added to your wallet after the person you invite completes registration.
          </p>
        </div>
        {options.length > 1 && (
          <label className="block max-w-sm space-y-2 text-sm font-semibold text-slate-800">
            <span>Who are you inviting?</span>
            <select className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3" value={selected.label} onChange={(event) => setKind(event.target.value)}>
              {options.map((option) => <option key={option.label} value={option.label}>{option.label}</option>)}
            </select>
          </label>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-lg bg-slate-100 px-4 py-2 font-mono text-lg font-bold text-slate-950">{selected.code}</span>
          <Button type="button" variant="outline" onClick={() => void copy(selected.code, 'Referral code')} className="gap-2">
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />} Copy code
          </Button>
          <Button type="button" onClick={() => void share()} disabled={!shareUrl} className="gap-2 bg-emerald-900 text-white hover:bg-emerald-950">
            <Share2 className="size-4" /> Share link
          </Button>
          <Button type="button" variant="outline" onClick={() => void downloadFlyer()} disabled={!shareUrl} className="gap-2">
            <Download className="size-4" /> Download PNG flyer
          </Button>
        </div>
        <div className="max-w-2xl rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-xs font-semibold text-slate-500">Your registration link</p>
          <p className="mt-1 break-all text-sm text-slate-800">{shareUrl || 'Preparing referral link…'}</p>
          <p className="mt-3 text-sm font-semibold text-emerald-900">
            Reward: ₦{selected.reward.toLocaleString('en-NG')} per successful registration
          </p>
        </div>
        <div className="grid max-w-xl grid-cols-3 gap-3 border-t border-slate-200 pt-4">
          <div><p className="text-xs text-slate-500">Successful</p><p className="mt-1 text-lg font-bold text-slate-950">{successfulReferrals}</p></div>
          <div><p className="text-xs text-slate-500">Paid</p><p className="mt-1 text-lg font-bold text-slate-950">₦{Number(paidRewards).toLocaleString('en-NG')}</p></div>
          <div><p className="text-xs text-slate-500">Pending</p><p className="mt-1 text-lg font-bold text-slate-950">₦{Number(pendingRewards).toLocaleString('en-NG')}</p></div>
        </div>
      </div>
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl bg-slate-50 p-4 text-center">
        <div ref={flyerRef}><QRCodeSVG value={shareUrl || 'https://example.invalid'} size={176} /></div>
        <p className="text-xs font-semibold text-slate-600">Scan to open the referral registration link</p>
        <p className="max-w-[200px] break-all text-[10px] leading-4 text-slate-500">{shareUrl}</p>
      </div>
    </section>
    {referredPeople.length > 0 && (
      <section className="rounded-2xl border border-emerald-100 bg-white p-5 shadow-sm sm:p-8">
        <div className="mb-5">
          <p className="text-sm font-semibold text-emerald-800">Successful referrals</p>
          <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-950">People and schools you referred</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">Each successful registration appears here with the date and reward earned.</p>
        </div>
        <div className="divide-y divide-slate-200 border-y border-slate-200">
          {referredPeople.map((person) => (
            <article key={person.id} className="grid gap-3 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900">{person.kind}</span>
                  <h3 className="text-lg font-black text-slate-950">{person.name}</h3>
                </div>
                <p className="mt-2 text-sm font-semibold text-emerald-900">
                  Congratulations! You earned ₦{Number(person.amount).toLocaleString('en-NG', { minimumFractionDigits: 2 })} for this successful registration.
                </p>
              </div>
              <time dateTime={person.registeredAt} className="text-sm font-semibold text-slate-500">
                {new Date(person.registeredAt).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })}
              </time>
            </article>
          ))}
        </div>
      </section>
    )}
    </div>
  )
}
