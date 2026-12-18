'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import {
  LayoutDashboard,
  Users,
  School,
  Wallet,
  GraduationCap,
  MessageSquare,
  BookOpen,
  FileText,
  Building2,
  HelpCircle,
  Menu,
  Smartphone,
} from 'lucide-react'

interface MobileNavProps {
  role: 'admin' | 'teacher' | 'parent' | 'student' | 'super-admin'
  isSidebarOpen: boolean
  onOpenSidebar: () => void
}

export function MobileNav({ role, isSidebarOpen, onOpenSidebar }: MobileNavProps) {
  const pathname = usePathname()

  const configMap = {
    admin: {
      activeColor: 'text-purple-700 dark:text-purple-300 font-black',
      activeBg: 'bg-purple-50 dark:bg-purple-500/15 border-purple-200 dark:border-purple-500/30 text-purple-800 dark:text-purple-300',
      items: [
        { label: 'Overview', icon: LayoutDashboard, href: '/dashboard/admin/overview' },
        { label: 'Students', icon: Users, href: '/dashboard/admin/users/students/list' },
        { label: 'Wallet', icon: Wallet, href: '/dashboard/admin/wallet' },
        { label: 'Bills', icon: Smartphone, href: '/dashboard/admin/bills' },
        { label: 'Hub', icon: MessageSquare, href: '/dashboard/admin/communication' },
      ],
    },
    teacher: {
      activeColor: 'text-red-700 dark:text-red-300 font-black',
      activeBg: 'bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-500/30 text-red-800 dark:text-red-300',
      items: [
        { label: 'Overview', icon: LayoutDashboard, href: '/dashboard/teacher/overview' },
        { label: 'Classes', icon: School, href: '/dashboard/teacher/my-classes' },
        { label: 'CBT', icon: GraduationCap, href: '/dashboard/teacher/assessments/create' },
        { label: 'Wallet', icon: Wallet, href: '/dashboard/teacher/wallet' },
        { label: 'Bills', icon: Smartphone, href: '/dashboard/teacher/bills' },
        { label: 'Messages', icon: MessageSquare, href: '/dashboard/teacher/communication/messages' },
      ],
    },
    parent: {
      activeColor: 'text-blue-700 dark:text-blue-300 font-black',
      activeBg: 'bg-blue-50 dark:bg-blue-500/15 border-blue-200 dark:border-blue-500/30 text-blue-800 dark:text-blue-300',
      items: [
        { label: 'Overview', icon: LayoutDashboard, href: '/dashboard/parent/overview' },
        { label: 'Children', icon: Users, href: '/dashboard/parent/children/list' },
        { label: 'Wallet', icon: Wallet, href: '/dashboard/parent/wallet' },
        { label: 'Bills', icon: Smartphone, href: '/dashboard/parent/bills' },
        { label: 'Reports', icon: FileText, href: '/dashboard/parent/results/report-card' },
      ],
    },
    student: {
      activeColor: 'text-green-700 dark:text-green-300 font-black',
      activeBg: 'bg-green-50 dark:bg-green-500/15 border-green-200 dark:border-green-500/30 text-green-800 dark:text-green-300',
      items: [
        { label: 'Overview', icon: LayoutDashboard, href: '/dashboard/student/overview' },
        { label: 'Wallet', icon: Wallet, href: '/dashboard/student/wallet' },
        { label: 'CBT', icon: GraduationCap, href: '/dashboard/student/assessments/upcoming' },
        { label: 'Library', icon: BookOpen, href: '/dashboard/student/library' },
      ],
    },
    'super-admin': {
      activeColor: 'text-amber-700 dark:text-amber-300 font-black',
      activeBg: 'bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300',
      items: [
        { label: 'Overview', icon: LayoutDashboard, href: '/dashboard/super-admin/overview' },
        { label: 'Schools', icon: Building2, href: '/dashboard/super-admin/schools' },
        { label: 'Wallet', icon: Wallet, href: '/dashboard/super-admin/wallets' },
        { label: 'VTU', icon: Smartphone, href: '/dashboard/super-admin/vtu' },
        { label: 'Users', icon: Users, href: '/dashboard/super-admin/users' },
        { label: 'Support', icon: HelpCircle, href: '/dashboard/super-admin/support' },
      ],
    },
  }

  const roleConfig = configMap[role] || configMap.admin

  return (
    <nav
      aria-label="Mobile navigation"
      aria-hidden={isSidebarOpen || undefined}
      className="mobile-bottom-nav fixed bottom-0 left-0 right-0 z-30 lg:hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border-t border-slate-200 dark:border-slate-700 shadow-[0_-10px_25px_rgba(0,0,0,0.12)] px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
    >
      <div className="mx-auto flex max-w-md items-center justify-around gap-1">
        {roleConfig.items.map((item) => {
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`)
          return (
            <Link
              key={item.label}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex min-w-0 flex-1 flex-col items-center justify-center rounded-2xl px-1 py-1.5 transition-all duration-200 group',
                isActive
                  ? roleConfig.activeBg + ' shadow-md'
                  : 'text-slate-600 hover:text-slate-950 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/60'
              )}
            >
              <item.icon
                className={cn(
                  'w-5 h-5 transition-transform duration-200 group-hover:scale-110',
                  isActive ? roleConfig.activeColor : 'text-slate-500 group-hover:text-slate-900 dark:text-slate-400 dark:group-hover:text-white'
                )}
              />
              <span className={cn('mobile-nav-label text-[10px] font-bold mt-0.5 tracking-tight', isActive ? roleConfig.activeColor : 'text-slate-600 dark:text-slate-400')}>
                {item.label}
              </span>
            </Link>
          )
        })}

        {/* Menu Tab to slide open the Sidebar Drawer */}
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-expanded={isSidebarOpen}
          aria-controls="mobile-sidebar-drawer"
          aria-label="Open full menu"
              className="flex min-w-0 flex-1 flex-col items-center justify-center rounded-2xl px-1 py-1.5 text-slate-600 hover:text-slate-950 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/60 transition-all duration-200 group"
        >
          <Menu className="w-5 h-5 text-slate-500 group-hover:text-slate-900 dark:text-slate-400 dark:group-hover:text-white transition-transform duration-200 group-hover:scale-110" />
          <span className="mobile-nav-label text-[10px] font-bold text-slate-600 mt-0.5 tracking-tight group-hover:text-slate-900 dark:text-slate-400 dark:group-hover:text-white">
            Menu
          </span>
        </button>
      </div>
    </nav>
  )
}
