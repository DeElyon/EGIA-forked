'use client'

import React, { useState, useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { Sidebar } from '@/components/layout/sidebar'
import { User, Download, X, Smartphone, CheckCircle, Menu, LogOut, ChevronDown, Settings, PanelLeftClose, PanelLeftOpen, School } from 'lucide-react'
import { createClient } from '@/utils/supabase/client'
import { DashboardRealtimeSync } from '@/components/realtime/DashboardRealtimeSync'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { PermissionRequest } from '@/components/notifications/PermissionRequest'
import { ThemeToggle } from '@/components/ThemeToggle'
import { SchoolRenewalReminderWidget } from '@/components/school/SchoolRenewalReminderWidget'
import { StudentRegistrationLockoutWidget } from '@/components/student/StudentRegistrationLockoutWidget'
import { MobileNav } from '@/components/layout/mobile-nav'
import { getParentCbtFeeAlerts } from '@/app/actions/assessments'
import { getDashboardIdentity } from '@/app/actions/user'
import { toast } from 'sonner'

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export default function DashboardLayout({
  children,
  role = 'admin',
  userEmail,
  schoolId,
  studentId,
  immersive = false,
}: {
  children: React.ReactNode
  role?: 'admin' | 'teacher' | 'parent' | 'student' | 'super-admin'
  userEmail?: string
  schoolId?: string | null
  studentId?: string | null
  immersive?: boolean
}) {
  const pathname = usePathname()
  const activeRole = role || 'admin'
  const [mounted, setMounted] = useState(false)
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [showInstallBtn, setShowInstallBtn] = useState(false)
  const [showIOSInstructions, setShowIOSInstructions] = useState(false)
  const [installedSuccess, setInstalledSuccess] = useState(false)

  // Mobile sidebar drawer state
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)
  const [isDesktopSidebarVisible, setIsDesktopSidebarVisible] = useState(true)
  const [showUserMenu, setShowUserMenu] = useState(false)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const userMenuRef = useRef<HTMLDivElement>(null)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [schoolLogoUrl, setSchoolLogoUrl] = useState<string | null>(null)
  const [schoolName, setSchoolName] = useState<string | null>(null)
  const [identityName, setIdentityName] = useState<string | null>(null)
  const [identityEmail, setIdentityEmail] = useState<string | null>(null)

  // Keep the mobile drawer modal, scrollable, and keyboard accessible.
  useEffect(() => {
    if (!isSidebarOpen) return

    const previousOverflow = document.body.style.overflow
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const drawer = document.getElementById('mobile-sidebar-drawer')
    const getFocusableElements = () => drawer?.querySelectorAll<HTMLElement>(
      'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    )
    document.body.style.overflow = 'hidden'

    drawer?.querySelector<HTMLElement>('[aria-label="Close Navigation"]')?.focus()

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSidebarOpen(false)
        setShowUserMenu(false)
        return
      }
      if (e.key !== 'Tab') return

      const focusableElements = getFocusableElements()
      if (!focusableElements?.length) return
      const firstElement = focusableElements[0]
      const lastElement = focusableElements[focusableElements.length - 1]

      if (e.shiftKey && document.activeElement === firstElement) {
        e.preventDefault()
        lastElement.focus()
      } else if (!e.shiftKey && document.activeElement === lastElement) {
        e.preventDefault()
        firstElement.focus()
      } else if (!drawer?.contains(document.activeElement)) {
        e.preventDefault()
        firstElement.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      previousFocus?.focus()
    }
  }, [isSidebarOpen])

  useEffect(() => {
    setIsSidebarOpen(false)
    setShowUserMenu(false)
  }, [pathname])

  useEffect(() => {
    if (!showUserMenu) return

    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !userMenuRef.current?.contains(event.target)) {
        setShowUserMenu(false)
      }
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowUserMenu(false)
        userMenuRef.current?.querySelector<HTMLButtonElement>('[aria-controls="dashboard-user-menu"]')?.focus()
      }
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [showUserMenu])

  useEffect(() => {
    setMounted(true)
    getDashboardIdentity()
      .then((identity) => {
        setAvatarUrl(identity?.avatarUrl || null)
        setSchoolLogoUrl(identity?.schoolLogoUrl || null)
        setSchoolName(identity?.schoolName || null)
        setIdentityName(identity?.name || null)
        setIdentityEmail(identity?.email || null)
      })
      .catch((error: unknown) => {
        console.error('Could not load dashboard identity:', error)
      })

    const handleAppInstalled = () => {
      setDeferredPrompt(null)
      setShowInstallBtn(false)
      setShowIOSInstructions(false)
      setInstalledSuccess(true)
      toast.success('EL Learners was added to your device.')
      window.setTimeout(() => setInstalledSuccess(false), 5000)
    }
    window.addEventListener('appinstalled', handleAppInstalled)

    const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
                          (window.navigator as Navigator & { standalone?: boolean }).standalone === true

    if (isStandalone) {
      return () => window.removeEventListener('appinstalled', handleAppInstalled)
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
      setShowInstallBtn(true)
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)

    const isIOS = (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) && !('MSStream' in window)
    if (isIOS) {
      setShowInstallBtn(true)
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  useEffect(() => {
    if (activeRole !== 'parent') return

    let active = true
    getParentCbtFeeAlerts()
      .then((alerts) => {
        if (!active || alerts.length === 0) return
        const key = `el-learners:fee-alert:${new Date().toISOString().slice(0, 10)}`
        if (window.sessionStorage.getItem(key)) return
        window.sessionStorage.setItem(key, 'shown')
        toast.warning('School fee payment needed', {
          description: alerts.map((alert) =>
            `${alert.studentName}: ${alert.paidPercentage.toFixed(1)}% paid; ${alert.requiredPercentage}% is required for CBT access.`,
          ).join(' '),
          duration: 10_000,
        })
      })
      .catch((error: unknown) => {
        console.error('Could not load linked student fee clearance alerts:', error)
      })

    return () => {
      active = false
    }
  }, [activeRole])

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt()
        const { outcome } = await deferredPrompt.userChoice
        if (outcome === 'accepted') {
          setDeferredPrompt(null)
          setShowInstallBtn(false)
          setInstalledSuccess(true)
          setTimeout(() => setInstalledSuccess(false), 5000)
        }
      } catch (error) {
        console.error('Could not open the app install prompt:', error)
        toast.error('App installation could not be started. Please use your browser menu to install.')
      }
    } else {
      setShowIOSInstructions(!showIOSInstructions)
    }
  }

  const themeColors = {
    'super-admin': {
      btn: 'bg-amber-500 hover:bg-amber-600 text-slate-950 shadow-amber-100 border-amber-400',
      text: 'text-amber-600'
    },
    student: {
      btn: 'bg-green-600 hover:bg-green-700 text-white shadow-green-100 border-green-500',
      text: 'text-green-600'
    },
    parent: {
      btn: 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-100 border-blue-500',
      text: 'text-blue-600'
    },
    teacher: {
      btn: 'bg-red-600 hover:bg-red-700 text-white shadow-red-100 border-red-500',
      text: 'text-red-600'
    },
    admin: {
      btn: 'bg-purple-600 hover:bg-purple-700 text-white shadow-purple-100 border-purple-500',
      text: 'text-purple-600'
    },
  }[activeRole] || {
    btn: 'bg-purple-600 hover:bg-purple-700 text-white shadow-purple-100 border-purple-500',
    text: 'text-purple-600'
  }

  const profileHref = {
    student: '/dashboard/student/profile',
    teacher: '/dashboard/teacher/profile',
    parent: '/dashboard/parent/settings/profile',
    admin: '/dashboard/admin/settings',
    'super-admin': '/admin/super-admin',
  }[activeRole]
  const settingsHref = {
    student: '/dashboard/student/profile/settings',
    teacher: '/dashboard/teacher/profile/settings',
    parent: '/dashboard/parent/settings/profile',
    admin: '/dashboard/admin/settings',
    'super-admin': '/admin/super-admin',
  }[activeRole]

  if (immersive) return <>{children}</>

  return (
    <div className="relative flex min-h-dvh bg-transparent">
      {mounted && <DashboardRealtimeSync role={role} />}
      {mounted && activeRole === 'admin' && (
        <SchoolRenewalReminderWidget schoolId={schoolId || null} />
      )}
      {mounted && activeRole === 'student' && (
        <StudentRegistrationLockoutWidget studentId={studentId || null} />
      )}
      {/* Mobile Sidebar backdrop overlay */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-[2000] lg:hidden backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setIsSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Responsive Sidebar Drawer */}
      <div
        id="mobile-sidebar-drawer"
        role={isSidebarOpen ? 'dialog' : undefined}
        aria-modal={isSidebarOpen || undefined}
        aria-label={isSidebarOpen ? 'Navigation Menu' : undefined}
        className={`${isSidebarOpen ? 'relative z-[2001]' : 'z-50'} lg:static lg:z-auto ${isSidebarOpen ? '' : 'hidden lg:block'} ${isDesktopSidebarVisible ? '' : 'lg:hidden'}`}
      >
        <Sidebar
          role={activeRole}
          avatarUrl={avatarUrl}
          schoolLogoUrl={schoolLogoUrl}
          schoolName={schoolName}
          identityName={identityName}
          userEmail={identityEmail || userEmail}
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
        />
      </div>

      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        <header
          aria-hidden={isSidebarOpen || undefined}
          className="dashboard-header sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-white/90 px-3 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/90 sm:h-20 sm:px-6"
        >
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setIsDesktopSidebarVisible((visible) => !visible)}
              aria-label={isDesktopSidebarVisible ? 'Close sidebar' : 'Open sidebar'}
              aria-expanded={isDesktopSidebarVisible}
              aria-controls="mobile-sidebar-drawer"
              className="hidden rounded-xl border border-slate-200 bg-white/80 p-2 text-slate-600 shadow-sm hover:bg-white focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800 lg:inline-flex"
            >
              {isDesktopSidebarVisible ? <PanelLeftClose className="h-5 w-5" /> : <PanelLeftOpen className="h-5 w-5" />}
            </button>
            {/* Hamburger Button for Mobile Drawer Toggle */}
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 shadow-sm transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 lg:hidden"
              aria-label="Open navigation menu"
              aria-expanded={isSidebarOpen}
              aria-controls="mobile-sidebar-drawer"
            >
              <Menu className="w-5 h-5" />
            </button>
            {['teacher', 'parent', 'student'].includes(activeRole) && schoolName ? (
              <div className="flex min-w-0 max-w-[calc(100vw-220px)] items-center gap-2 rounded-xl border border-slate-200 bg-white/75 px-2 py-1.5 shadow-sm dark:border-slate-700 dark:bg-slate-900/75 sm:max-w-[280px] sm:gap-3 sm:px-3">
                <div className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800 sm:size-9">
                  {schoolLogoUrl ? (
                    <img
                      src={schoolLogoUrl}
                      alt={`${schoolName} logo`}
                      className="h-full w-full object-contain"
                      onError={(event) => { event.currentTarget.style.display = 'none' }}
                    />
                  ) : (
                    <School className="size-4 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 leading-tight">
                  <p className="hidden truncate text-[9px] font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400 sm:block sm:text-[10px]">School</p>
                  <p className="truncate text-xs font-extrabold text-slate-900 dark:text-white sm:text-sm" title={schoolName}>{schoolName}</p>
                </div>
              </div>
            ) : (
              <h1 className="truncate text-xs font-semibold uppercase tracking-[0.12em] text-slate-500 sm:tracking-[0.18em] dark:text-slate-400">Dashboard <span className="px-1 text-slate-300">/</span> <span className="text-slate-900 dark:text-white">{activeRole}</span></h1>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-4">
            {mounted && <ThemeToggle />}
            {mounted && <NotificationBell />}
            <div className="h-10 w-[1px] bg-slate-200 dark:bg-slate-700 mx-1 hidden sm:block"></div>
            <div ref={userMenuRef} className="relative flex items-center gap-3 pl-2">
              <button
                type="button"
                onClick={() => setShowUserMenu(!showUserMenu)}
                aria-expanded={showUserMenu}
                aria-controls="dashboard-user-menu"
                aria-label="User Account Menu"
                className="flex items-center gap-2 rounded-xl p-1 transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-400 dark:hover:bg-slate-800 sm:gap-3"
              >
                <div className="text-right hidden md:block">
                  <p className="text-xs font-black text-slate-900 dark:text-white">{identityName || 'EL LEARNERS'}</p>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{identityEmail || userEmail || `${activeRole} Portal`}</p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-md overflow-hidden">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt=""
                      className="h-full w-full object-cover"
                      onError={() => setAvatarUrl(null)}
                    />
                  ) : (
                    <User className="w-5 h-5" />
                  )}
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
              </button>

              {showUserMenu && (
                <div id="dashboard-user-menu" className="dashboard-clay-popover absolute right-0 top-14 z-50 w-56 space-y-1 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl animate-in fade-in zoom-in-95 duration-150 dark:border-slate-800 dark:bg-slate-900">
                  <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                    <p className="text-xs font-black text-slate-900 dark:text-white capitalize">{activeRole} Identity</p>
                    <p className="text-[10px] font-bold text-slate-400 truncate">{identityEmail || userEmail || 'Active Portal'}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowUserMenu(false)
                      window.location.href = profileHref
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                  >
                    <User className="w-3.5 h-3.5" /> My Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowUserMenu(false)
                      window.location.href = settingsHref
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                  >
                    <Settings className="w-3.5 h-3.5" /> Settings
                  </button>
                  {showInstallBtn && (
                    <div className="space-y-2 border-t border-slate-100 px-1 pt-2 dark:border-slate-800 lg:hidden">
                      <button
                        type="button"
                        onClick={handleInstallClick}
                        aria-expanded={showIOSInstructions}
                        className="w-full rounded-xl px-2 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Download className="mr-2 inline h-3.5 w-3.5" /> Install EL Learners
                      </button>
                      {showIOSInstructions && (
                        <p className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          In Safari, tap Share, choose “Add to Home Screen,” then tap Add.
                        </p>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={isSigningOut}
                    onClick={async () => {
                      setIsSigningOut(true)
                      try {
                        const supabase = createClient()
                        const { error } = await supabase.auth.signOut()
                        if (error) throw error
                        window.location.assign('/auth/signin')
                      } catch (error) {
                        console.error('Could not sign out of the dashboard:', error)
                        toast.error('Sign out failed. Please try again.')
                        setIsSigningOut(false)
                      }
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:cursor-wait disabled:opacity-60 dark:hover:bg-rose-950/30"
                  >
                    <LogOut className="w-3.5 h-3.5" /> {isSigningOut ? 'Signing out…' : 'Sign out'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main
          aria-hidden={isSidebarOpen || undefined}
          className="dashboard-main relative flex-1 bg-transparent pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-0"
        >
          {mounted && <PermissionRequest />}
          {children}

          {/* Floating interactive PWA Download / Install App Prompt Widget */}
          {showInstallBtn && (
            <div className="fixed bottom-20 right-4 z-50 hidden flex-col items-end lg:bottom-64 lg:right-6 lg:flex">
              {/* iOS Manual PWA Install Instructions Popover */}
              {showIOSInstructions && (
                <div className="mb-3 max-w-xs rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl animate-in slide-in-from-bottom-5 duration-300 dark:border-slate-700 dark:bg-slate-900">
                  <div className="flex justify-between items-start mb-2">
                    <h3 className="font-black text-slate-900 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-slate-700" /> PWA Install on iOS
                    </h3>
                    <button
                      onClick={() => setShowIOSInstructions(false)}
                      aria-label="Close install instructions"
                      className="text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 font-semibold leading-relaxed">
                    Install <strong>EL LEARNERS</strong> directly to your home screen:
                  </p>
                  <ol className="list-decimal list-inside text-[11px] text-slate-600 font-bold space-y-1 mt-1.5">
                    <li>Tap the Safari <span className="text-blue-600">Share button</span> (square with arrow up).</li>
                    <li>Scroll down and select <span className="text-slate-900">"Add to Home Screen"</span>.</li>
                    <li>Tap <span className="text-blue-600">"Add"</span> to finish.</li>
                  </ol>
                </div>
              )}

              <button
                onClick={handleInstallClick}
                aria-expanded={showIOSInstructions}
                className={`flex min-h-11 items-center gap-2 rounded-full border px-4 py-3 text-xs font-bold shadow-xl transition-transform hover:scale-[1.02] active:scale-[0.98] ${themeColors.btn}`}
              >
                <Download className="w-4 h-4 animate-bounce" />
                INSTALL EL LEARNERS
              </button>
            </div>
          )}

          {/* PWA Successful Installation Prompt Banner */}
          {installedSuccess && (
            <div className="fixed bottom-20 right-4 z-50 hidden max-w-[calc(100vw-2rem)] items-center gap-3 rounded-2xl border border-emerald-200 bg-white p-4 shadow-2xl animate-in fade-in zoom-in duration-300 dark:border-emerald-800 dark:bg-slate-900 lg:bottom-64 lg:right-6 lg:max-w-sm lg:flex">
              <div className="bg-emerald-100 p-2 rounded-xl text-emerald-600">
                <CheckCircle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-black text-slate-900">Application Installed!</p>
                <p className="text-[10px] font-bold text-slate-400">EL LEARNERS is now accessible directly on your device desktop.</p>
              </div>
              <button onClick={() => setInstalledSuccess(false)} className="text-slate-400 hover:text-slate-600 ml-2">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </main>

        {/* Premium Glassmorphic Mobile Bottom Navigation Bar */}
        <MobileNav role={role} isSidebarOpen={isSidebarOpen} onOpenSidebar={() => setIsSidebarOpen(true)} />
      </div>
    </div>
  )
}
