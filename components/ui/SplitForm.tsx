'use client'

import React, { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

type SplitFormProps = {
  title?: string
  subtitle?: string
  formTitle?: string
  emailLabel?: string
  passwordLabel?: string
  rememberText?: string
  forgotText?: string
  buttonText?: string
  appLogo?: string
  images?: string[]
  imageChangeInterval?: number
  onSubmit?: (data: { email: string; password: string; remember: boolean }) => void
  maxWidth?: string
  height?: string
  backgroundColor?: string
  leftPanelBgColor?: string
  leftPanelTextColor?: string
  leftPanelSubtitleColor?: string
  imageOpacity?: number
  imageScale?: number
  indicatorActiveColor?: string
  indicatorInactiveColor?: string
  formTitleColor?: string
  labelColor?: string
  inputBgColor?: string
  inputFocusBgColor?: string
  inputFocusRingColor?: string
  buttonBgColor?: string
  buttonTextColor?: string
  className?: string
}

export const SplitForm: React.FC<SplitFormProps> = ({
  title,
  subtitle,
  formTitle,
  emailLabel,
  passwordLabel,
  rememberText,
  forgotText,
  buttonText,
  appLogo = '/app-logo.png',
  images = [],
  imageChangeInterval = 5000,
  onSubmit,
  maxWidth = '56rem',
  height = '640px',
  backgroundColor = '#ffffff',
  leftPanelBgColor = '#111827',
  leftPanelTextColor = '#ffffff',
  leftPanelSubtitleColor = '#e2e8f0',
  imageOpacity = 0.56,
  indicatorActiveColor = '#ffffff',
  indicatorInactiveColor = 'rgba(255,255,255,.55)',
  formTitleColor = '#1f2937',
  labelColor = '#374151',
  inputBgColor = '#f8fafc',
  inputFocusBgColor = '#ffffff',
  inputFocusRingColor = '#4f46e5',
  buttonBgColor = '#4338ca',
  buttonTextColor = '#ffffff',
  className = '',
}) => {
  const [currentImageIndex, setCurrentImageIndex] = useState(0)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)

  useEffect(() => {
    if (images.length < 2 || imageChangeInterval <= 0) return
    const interval = window.setInterval(() => {
      setCurrentImageIndex((index) => (index + 1) % images.length)
    }, imageChangeInterval)
    return () => window.clearInterval(interval)
  }, [images.length, imageChangeInterval])

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onSubmit?.({ email: email.trim(), password, remember })
  }

  const photoPanel = images.length > 0 ? (
    <section
      aria-label="A glimpse into learning at EL Learners"
      className="relative isolate flex min-h-44 flex-col justify-between overflow-hidden px-6 py-5 text-white sm:min-h-52 sm:px-8 sm:py-7 lg:min-h-0 lg:w-[48%] lg:px-10 lg:py-9"
      style={{ backgroundColor: leftPanelBgColor, color: leftPanelTextColor }}
    >
      <img
        key={images[currentImageIndex]}
        src={images[currentImageIndex]}
        alt=""
        className="absolute inset-0 -z-20 h-full w-full object-cover"
        style={{ opacity: imageOpacity }}
        onError={(event) => { event.currentTarget.style.visibility = 'hidden' }}
      />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-br from-slate-950/65 via-slate-950/25 to-indigo-950/65" />
      <div className="flex items-center justify-between gap-4">
        {appLogo ? <img src={appLogo} alt="EL Learners App" className="h-10 w-auto max-w-40 rounded-lg object-contain sm:h-12" /> : <span className="text-sm font-bold tracking-wide">EL LEARNERS</span>}
        {images.length > 1 && <div className="flex gap-2" aria-label={`Image ${currentImageIndex + 1} of ${images.length}`}>
          {images.map((_, index) => <span key={index} className="h-2 w-2 rounded-full" style={{ backgroundColor: index === currentImageIndex ? indicatorActiveColor : indicatorInactiveColor }} />)}
        </div>}
      </div>
      <div className="max-w-md pb-0.5">
        {title && <h2 className="text-xl font-bold leading-tight sm:text-2xl lg:text-3xl">{title}</h2>}
        {subtitle && <p className="mt-1.5 max-w-sm text-xs leading-5 sm:mt-2 sm:text-sm" style={{ color: leftPanelSubtitleColor }}>{subtitle}</p>}
      </div>
    </section>
  ) : null

  return (
    <div
      className={cn('w-full overflow-hidden rounded-3xl border border-slate-200 shadow-2xl shadow-slate-900/10 dark:border-slate-700 dark:shadow-black/30', className)}
      style={{ maxWidth, backgroundColor }}
    >
      <div className="flex flex-col lg:min-h-[min(640px,calc(100svh-3rem))] lg:flex-row">
        {photoPanel}
        <div className="flex min-w-0 flex-1 flex-col justify-center px-5 py-6 sm:px-8 sm:py-8 lg:px-10 lg:py-10" style={{ backgroundColor }}>
          {formTitle && <h2 className="mb-5 text-xl font-bold sm:mb-6 sm:text-2xl" style={{ color: formTitleColor }}>{formTitle}</h2>}
          <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
            {emailLabel && <div className="space-y-2">
              <label htmlFor="signin-identifier" className="block text-sm font-semibold" style={{ color: labelColor }}>{emailLabel}</label>
              <input
                id="signin-identifier"
                name="identifier"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="h-12 w-full rounded-xl border border-slate-300 px-4 text-base text-slate-950 outline-none transition focus:border-indigo-600 focus:ring-4 focus:ring-[var(--input-focus)] dark:border-slate-600 dark:text-white"
                style={{ backgroundColor: inputBgColor, '--input-focus': `${inputFocusRingColor}26` } as React.CSSProperties}
                onFocus={(event) => { event.currentTarget.style.backgroundColor = inputFocusBgColor }}
                onBlur={(event) => { event.currentTarget.style.backgroundColor = inputBgColor }}
              />
            </div>}
            {passwordLabel && <div className="space-y-2">
              <label htmlFor="signin-password" className="block text-sm font-semibold" style={{ color: labelColor }}>{passwordLabel}</label>
              <input
                id="signin-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="h-12 w-full rounded-xl border border-slate-300 px-4 text-base text-slate-950 outline-none transition focus:border-indigo-600 focus:ring-4 focus:ring-[var(--input-focus)] dark:border-slate-600 dark:text-white"
                style={{ backgroundColor: inputBgColor, '--input-focus': `${inputFocusRingColor}26` } as React.CSSProperties}
                onFocus={(event) => { event.currentTarget.style.backgroundColor = inputFocusBgColor }}
                onBlur={(event) => { event.currentTarget.style.backgroundColor = inputBgColor }}
              />
            </div>}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-0.5 text-sm">
              {rememberText && <label className="flex min-h-11 cursor-pointer items-center gap-2.5" style={{ color: labelColor }}>
                <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} className="size-4 rounded border-slate-300 accent-indigo-700 focus:ring-2 focus:ring-indigo-600" />
                <span>{rememberText}</span>
              </label>}
              {forgotText && <a href="/auth/forgot-password" className="inline-flex min-h-11 items-center font-semibold text-indigo-700 underline underline-offset-4 hover:text-indigo-900 dark:text-indigo-300">{forgotText}</a>}
            </div>
            <button type="submit" className="mt-1 min-h-12 w-full rounded-xl px-5 py-3 text-sm font-bold tracking-wide shadow-sm transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-60" style={{ backgroundColor: buttonBgColor, color: buttonTextColor }}>
              {buttonText || 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
