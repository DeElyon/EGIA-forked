'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { createClient } from '@/utils/supabase/client'
import {
  LayoutDashboard,
  Users,
  GraduationCap,
  BookOpen,
  CreditCard,
  MessageSquare,
  Settings,
  ShieldAlert,
  Calendar,
  LogOut,
  School,
  User,
  Award,
  FileText,
  Wallet,
  Clock,
  Gamepad2,
  Video,
  Radio,
  Sparkles,
  X,
  BookMarked,
  BarChart3,
  MonitorPlay,
  FolderOpen,
  HelpCircle,
  Bell,
  Building2,
  Shield,
  Activity,
  Share2,
  ChevronDown,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'

interface SidebarProps {
  role: 'admin' | 'teacher' | 'parent' | 'student' | 'super-admin'
  isOpen?: boolean
  onClose?: () => void
}

type SidebarLink = {
  label: string
  icon: LucideIcon
  href: string
}

type SidebarGroup = {
  id: string
  label: string
  icon: LucideIcon
  links: SidebarLink[]
}

const SIDEBAR_GROUPS: Omit<SidebarGroup, 'links'>[] = [
  { id: 'home', label: 'Home', icon: LayoutDashboard },
  { id: 'learning', label: 'Learning', icon: BookOpen },
  { id: 'people', label: 'People & schools', icon: Users },
  { id: 'services', label: 'Money & services', icon: Wallet },
  { id: 'communication', label: 'Messages & support', icon: MessageSquare },
  { id: 'insights', label: 'Reports & operations', icon: BarChart3 },
  { id: 'account', label: 'Account', icon: Settings },
  { id: 'more', label: 'More', icon: FolderOpen },
]

function getSidebarGroupId(link: SidebarLink) {
  const href = link.href.toLowerCase()
  if (href.endsWith('/overview')) return 'home'
  if (/\/wallet|\/bills|\/vtu|\/finance\/|\/payments\//.test(href)) return 'services'
  if (/\/communication|\/support|\/disputes|\/notifications|\/help\//.test(href)) return 'communication'
  if (/\/users\/|\/children|\/schools|\/applications|\/gifts|\/bulk-registration|\/transfers|\/transfer$|\/my-classes|\/active-users|\/disciplinary/.test(href)) return 'people'
  if (/\/reports|\/analytics|\/system$/.test(href)) return 'insights'
  if (/\/settings|\/profile$|\/referrals/.test(href)) return 'account'
  if (/\/learn-ai|\/academics|\/assessment|\/cbt|\/cbts|\/library|\/lesson|\/results|\/video|\/weekend-live|\/materials|\/online-prep|\/adult-education|\/games|\/timetable|\/calendar|\/study-planner|\/leaderboard/.test(href)) return 'learning'
  return 'more'
}

export function Sidebar({ role, isOpen = false, onClose }: SidebarProps) {
  const pathname = usePathname()
  const [openGroups, setOpenGroups] = React.useState<Record<string, boolean>>({})

  const configMap = {
    'super-admin': {
      color: 'sidebar-surface border-r border-slate-200',
      activeColor: 'bg-amber-50 text-amber-950 ring-1 ring-amber-200',
      links: [
        { label: 'Overview', icon: LayoutDashboard, href: '/dashboard/super-admin/overview' },
        { label: 'Learn AI Chat', icon: Sparkles, href: '/dashboard/learn-ai' },
        { label: 'Applications Queue', icon: Building2, href: '/dashboard/super-admin/applications' },
        { label: 'Support Tickets', icon: HelpCircle, href: '/dashboard/super-admin/support' },
        { label: 'Dispute Resolution', icon: Shield, href: '/dashboard/super-admin/disputes' },
        { label: 'Active Schools', icon: School, href: '/dashboard/super-admin/schools' },
        { label: 'User Management & Suspensions', icon: Users, href: '/dashboard/super-admin/users' },
        { label: 'Disciplinary Records', icon: ShieldAlert, href: '/dashboard/super-admin/disciplinary' },
        { label: 'Student Gifting', icon: Award, href: '/dashboard/super-admin/gifts' },
        { label: 'CBT Approvals', icon: GraduationCap, href: '/dashboard/super-admin/cbts' },
        { label: 'Real-Time Wallets & Ledger', icon: Wallet, href: '/dashboard/super-admin/wallets' },
        { label: 'My Wallet', icon: Wallet, href: '/dashboard/super-admin/wallet' },
        { label: 'Buy Bills', icon: CreditCard, href: '/dashboard/super-admin/bills' },
        { label: 'Active Users', icon: User, href: '/dashboard/super-admin/active-users' },
        { label: 'Students List', icon: Users, href: '/dashboard/admin/users/students/list' },
        { label: 'Bulk Registration', icon: Users, href: '/dashboard/super-admin/bulk-registration' },
        { label: 'Teachers List', icon: User, href: '/dashboard/admin/users/teachers/list' },
        { label: 'Institution Transfers', icon: School, href: '/dashboard/admin/transfers' },
        { label: 'Academics Control', icon: BookOpen, href: '/dashboard/admin/academics' },
        { label: 'School Calendar', icon: Calendar, href: '/dashboard/admin/academics/calendar' },
        { label: 'Library Catalog', icon: BookMarked, href: '/dashboard/admin/library/books' },
        { label: 'Assessments Log', icon: GraduationCap, href: '/dashboard/admin/assessments' },
        { label: 'Disciplinary Records', icon: ShieldAlert, href: '/dashboard/admin/disciplinary' },
        { label: 'Pending Fees', icon: Clock, href: '/dashboard/admin/finance/fees/pending' },
        { label: 'Fees Structure', icon: CreditCard, href: '/dashboard/admin/finance/fees/structure' },
        { label: 'School Wallet', icon: Wallet, href: '/dashboard/admin/wallet' },
        { label: 'Buy Bills', icon: CreditCard, href: '/dashboard/admin/bills' },
        { label: 'VTU & Teacher Payroll', icon: Wallet, href: '/dashboard/super-admin/vtu' },
        { label: 'Communication Hub', icon: MessageSquare, href: '/dashboard/admin/communication' },
        { label: 'School Support', icon: HelpCircle, href: '/dashboard/admin/communication/support' },
        { label: 'Disputes', icon: Shield, href: '/dashboard/admin/communication/disputes' },
        { label: 'Notifications', icon: Bell, href: '/dashboard/admin/communication/notifications/history' },
        { label: 'Analytical Reports', icon: BarChart3, href: '/dashboard/admin/reports' },
        { label: 'Settings', icon: Settings, href: '/dashboard/admin/settings' },
        { label: 'Manage Adult Videos', icon: MonitorPlay, href: '/dashboard/admin/adult-education/video-classes' },
        { label: 'Manage Adult Assignments', icon: FileText, href: '/dashboard/admin/adult-education/assignments' },
        { label: 'Manage Adult Saved Sessions', icon: BookMarked, href: '/dashboard/admin/adult-education/saved-sessions' },
        { label: 'Manage Adult Live Classes', icon: Video, href: '/dashboard/admin/adult-education/live-classes' },
        { label: 'Online Exam Prep', icon: BookOpen, href: '/dashboard/super-admin/online-prep' },
        { label: 'System Operations', icon: Activity, href: '/dashboard/super-admin/system' },
      ]
    },
    admin: {
      color: 'sidebar-surface border-r border-slate-200',
      activeColor: 'bg-violet-50 text-violet-950 ring-1 ring-violet-200',
      links: [
        { label: 'Overview', icon: LayoutDashboard, href: '/dashboard/admin/overview' },
        { label: 'Learn AI Chat', icon: Sparkles, href: '/dashboard/learn-ai' },
        { label: 'Refer & earn', icon: Share2, href: '/dashboard/referrals' },
        { label: 'Students List', icon: Users, href: '/dashboard/admin/users/students/list' },
        { label: 'Teachers List', icon: User, href: '/dashboard/admin/users/teachers/list' },
        { label: 'Academics Control', icon: BookOpen, href: '/dashboard/admin/academics' },
        { label: 'Online Exam Prep', icon: BookOpen, href: '/dashboard/admin/online-prep' },
        { label: 'Library Catalog', icon: BookMarked, href: '/dashboard/admin/library/books' },
        { label: 'Assessments Log', icon: GraduationCap, href: '/dashboard/admin/assessments' },
        { label: 'Disciplinary Records', icon: ShieldAlert, href: '/dashboard/admin/disciplinary' },
        { label: 'Pending Fees', icon: Clock, href: '/dashboard/admin/finance/fees/pending' },
        { label: 'Fees Structure', icon: CreditCard, href: '/dashboard/admin/finance/fees/structure' },
        { label: 'School Wallet', icon: Wallet, href: '/dashboard/admin/wallet' },
        { label: 'Buy Bills', icon: CreditCard, href: '/dashboard/admin/bills' },
        { label: 'Teacher Utility & Payroll', icon: Wallet, href: '/dashboard/admin/finance/teacher-requests' },
        { label: 'Communication Hub', icon: MessageSquare, href: '/dashboard/admin/communication' },
        { label: 'Notifications', icon: Bell, href: '/dashboard/admin/communication/notifications/history' },
        { label: 'Analytical Reports', icon: BarChart3, href: '/dashboard/admin/reports' },
        { label: 'Settings', icon: Settings, href: '/dashboard/admin/settings' },
      ]
    },
    teacher: {
      color: 'sidebar-surface border-r border-slate-200',
      activeColor: 'bg-rose-50 text-rose-950 ring-1 ring-rose-200',
      links: [
        { label: 'Overview', icon: LayoutDashboard, href: '/dashboard/teacher/overview' },
        { label: 'Learn AI Chat', icon: Sparkles, href: '/dashboard/learn-ai' },
        { label: 'Refer & earn', icon: Share2, href: '/dashboard/referrals' },
        { label: 'My Classes', icon: School, href: '/dashboard/teacher/my-classes' },
        { label: 'Assessments Desk', icon: GraduationCap, href: '/dashboard/teacher/assessments/create' },
        { label: 'Attendance Registry', icon: Calendar, href: '/dashboard/teacher/attendance/mark' },
        { label: 'CBT Proctor Control', icon: MonitorPlay, href: '/dashboard/teacher/cbt/monitor' },
        { label: 'Learning Materials', icon: FolderOpen, href: '/dashboard/teacher/materials/upload' },
        { label: 'Video Lecture Rooms', icon: Video, href: '/dashboard/teacher/video-sessions' },
        { label: 'Lesson Notes Catalog', icon: FileText, href: '/dashboard/teacher/lesson-notes' },
        { label: 'Results & Compilation', icon: Award, href: '/dashboard/teacher/results' },
        { label: 'Analytics Panel', icon: BarChart3, href: '/dashboard/teacher/analytics/student-growth' },
        { label: 'Communication Desk', icon: MessageSquare, href: '/dashboard/teacher/communication/messages' },
        { label: 'School Calendar', icon: Calendar, href: '/dashboard/teacher/calendar' },
        { label: 'Support Desk', icon: HelpCircle, href: '/dashboard/teacher/communication/support-tickets' },
        { label: 'Disputes', icon: Shield, href: '/dashboard/teacher/communication/disputes' },
        { label: 'Notifications', icon: Bell, href: '/dashboard/teacher/communication/notifications' },
        { label: 'My Wallet', icon: Wallet, href: '/dashboard/teacher/wallet' },
        { label: 'Buy Bills', icon: CreditCard, href: '/dashboard/teacher/bills' },
        { label: 'Profile Settings', icon: User, href: '/dashboard/teacher/profile' },
        { label: 'Change Institution', icon: School, href: '/dashboard/transfer' },
      ]
    },
    parent: {
      color: 'sidebar-surface border-r border-slate-200',
      activeColor: 'bg-blue-50 text-blue-950 ring-1 ring-blue-200',
      links: [
        { label: 'Dashboard', icon: LayoutDashboard, href: '/dashboard/parent/overview' },
        { label: 'Learn AI Chat', icon: Sparkles, href: '/dashboard/learn-ai' },
        { label: 'Refer & earn', icon: Share2, href: '/dashboard/referrals' },
        { label: 'My Children Profile', icon: Users, href: '/dashboard/parent/children/list' },
        { label: 'Parent Wallet', icon: Wallet, href: '/dashboard/parent/wallet' },
        { label: 'Buy Bills', icon: CreditCard, href: '/dashboard/parent/bills' },
        { label: 'Payments History', icon: CreditCard, href: '/dashboard/parent/payments/history' },
        { label: 'Library Catalog', icon: BookOpen, href: '/dashboard/parent/library/available' },
        { label: 'Report Cards Desk', icon: FileText, href: '/dashboard/parent/results/report-card' },
        { label: 'School Calendar', icon: Calendar, href: '/dashboard/parent/calendar' },
        { label: 'Communication Hub', icon: MessageSquare, href: '/dashboard/parent/communication' },
        { label: 'My Disputes', icon: Shield, href: '/dashboard/parent/communication/disputes' },
        { label: 'Notifications', icon: Bell, href: '/dashboard/parent/communication/notifications' },
        { label: 'Help & Support Desk', icon: HelpCircle, href: '/dashboard/parent/help/contact-support' },
        { label: 'My Support Tickets', icon: MessageSquare, href: '/dashboard/parent/communication/support/my-tickets' },
        { label: 'Settings', icon: Settings, href: '/dashboard/parent/settings/profile' },
        { label: 'Change Institution', icon: School, href: '/dashboard/transfer' },
      ]
    },
    student: {
      color: 'sidebar-surface border-r border-slate-200',
      activeColor: 'bg-emerald-50 text-emerald-950 ring-1 ring-emerald-200',
      links: [
        { label: 'Dashboard Overview', icon: LayoutDashboard, href: '/dashboard/student/overview' },
        { label: 'Learn AI Chat', icon: Sparkles, href: '/dashboard/learn-ai' },
        { label: 'Refer & earn', icon: Share2, href: '/dashboard/referrals' },
        { label: 'Learner Wallet', icon: Wallet, href: '/dashboard/student/wallet' },
        { label: 'Digital Library Desk', icon: BookOpen, href: '/dashboard/student/library' },
        { label: 'Video Lecture Rooms', icon: Video, href: '/dashboard/student/video-sessions' },
        { label: 'Weekend Live Classes', icon: Radio, href: '/dashboard/student/weekend-live' },
        { label: 'E-Books & Materials', icon: FolderOpen, href: '/dashboard/student/materials/e-books' },
        { label: 'CBT Assessments', icon: GraduationCap, href: '/dashboard/student/assessments/upcoming' },
        { label: 'School Calendar', icon: Calendar, href: '/dashboard/student/attendance/calendar' },
        { label: 'Study Planner Desk', icon: Clock, href: '/dashboard/student/study-planner/goals' },
        { label: 'Leaderboard Rankings', icon: BarChart3, href: '/dashboard/student/leaderboard' },
        { label: 'Change Institution', icon: School, href: '/dashboard/transfer' },
        { label: 'Results Sheet', icon: Award, href: '/dashboard/student/results/current' },
        { label: 'Communication Hub', icon: MessageSquare, href: '/dashboard/student/communication/messages' },
        { label: 'School Support', icon: HelpCircle, href: '/dashboard/student/communication/support' },
        { label: 'My Support Tickets', icon: MessageSquare, href: '/dashboard/student/communication/support/my-tickets' },
        { label: 'My Disputes', icon: Shield, href: '/dashboard/student/communication/disputes' },
        { label: 'Notifications', icon: Bell, href: '/dashboard/student/communication/notifications' },
        { label: 'Educational Games', icon: Gamepad2, href: '/dashboard/student/games' },
        { label: 'Class Timetable', icon: Calendar, href: '/dashboard/student/timetable' },
        { label: 'Profile Settings', icon: User, href: '/dashboard/student/profile' },
      ]
    }
  }

  const config = configMap[role] || configMap.admin
  const [isAdultEnrolled, setIsAdultEnrolled] = React.useState(false)
  const [isAppointedTeacher, setIsAppointedTeacher] = React.useState(false)
  const [schoolInfo, setSchoolInfo] = React.useState<{ name: string; logoUrl: string } | null>(null)
  const [adminRoleInfo, setAdminRoleInfo] = React.useState<{ level: string; department?: string | null } | null>(null)

  React.useEffect(() => {
    const supabase = createClient()
    async function loadSchoolBranding() {
      const { data } = await supabase.auth.getUser()
      const user = data?.user
      if (!user) return

      // Fetch user's school
      const userLookup = await supabase
        .from('user')
        .select('schoolid')
        .eq('id', user.id)
        .maybeSingle()
      if (userLookup.error) throw userLookup.error

      const userRec = (userLookup as unknown as { data: { schoolid?: string | null } | null }).data
      const schoolId = userRec?.schoolid || (typeof user.user_metadata?.school_id === 'string' ? user.user_metadata.school_id : null)

      if (schoolId) {
        const schoolLookup = await supabase
          .from('school')
          .select('name, logo_url')
          .eq('id', schoolId)
          .maybeSingle()
        if (schoolLookup.error) throw schoolLookup.error
        const school = (schoolLookup as unknown as { data: { name?: unknown; logo_url?: unknown } | null }).data

        if (school) {
          setSchoolInfo({
            name: typeof school.name === 'string' ? school.name : 'EL LEARNERS',
            logoUrl: typeof school.logo_url === 'string' ? school.logo_url : '/logo.svg',
          })
        }
      }

      // Fetch admin role level if role is admin
      if (role === 'admin') {
        const roleLookup = await supabase
          .from('school_admin_roles')
          .select('level, department')
          .eq('userid', user.id)
          .eq('is_active', true)
          .maybeSingle()
        if (roleLookup.error) throw roleLookup.error
        const roleRec = (roleLookup as unknown as { data: { level?: unknown; department?: unknown } | null }).data

        if (roleRec) {
          setAdminRoleInfo({
            level: typeof roleRec.level === 'string' ? roleRec.level : 'PRIMARY_ADMIN',
            department: typeof roleRec.department === 'string' ? roleRec.department : null,
          })
        }
      }
    }

    loadSchoolBranding().catch((error: unknown) => {
      console.error('Could not load dashboard school branding:', error)
    })
  }, [role])

  React.useEffect(() => {
    if (role === 'parent') {
      import('@/app/actions/adult-education').then(({ checkWeeklyPaymentStatus }) => {
        checkWeeklyPaymentStatus().then(status => {
          setIsAdultEnrolled(!!status.enrolled)
        }).catch(err => console.error(err))
      })
    } else if (role === 'teacher') {
      import('@/app/actions/adult-education').then(({ isTeacherAppointedForAdultEd }) => {
        isTeacherAppointedForAdultEd().then(appointed => {
          setIsAppointedTeacher(!!appointed)
        }).catch(err => console.error(err))
      })
    }
  }, [role])

  // Dynamically append Adult Education links if applicable
  const links = config.links.filter((link) => {
    if (role !== 'admin') return true
    const isPrimaryAdmin = adminRoleInfo?.level === 'PRIMARY_ADMIN'
    if ((link.href.includes('/finance/') || link.href === '/dashboard/admin/wallet') && !isPrimaryAdmin) {
      return false
    }
    if (adminRoleInfo?.level.startsWith('HOD_') && link.href === '/dashboard/admin/disciplinary') {
      return false
    }
    return true
  })
  if (role === 'parent' && isAdultEnrolled) {
    links.push(
      { label: 'Adult Video Classes/Sessions', icon: MonitorPlay, href: '/dashboard/parent/adult-education/video-classes' },
      { label: 'Adult Assignment and Assessment', icon: FileText, href: '/dashboard/parent/adult-education/assignments' },
      { label: 'Saved Sessions', icon: BookMarked, href: '/dashboard/parent/adult-education/saved-sessions' },
      { label: 'Live Classes', icon: Video, href: '/dashboard/parent/adult-education/live-classes' },
    )
  } else if (role === 'teacher' && isAppointedTeacher) {
    links.push(
      { label: 'Manage Adult Videos', icon: MonitorPlay, href: '/dashboard/teacher/adult-education/video-classes' },
      { label: 'Manage Adult Assignments', icon: FileText, href: '/dashboard/teacher/adult-education/assignments' },
      { label: 'Manage Adult Saved Sessions', icon: BookMarked, href: '/dashboard/teacher/adult-education/saved-sessions' },
      { label: 'Manage Adult Live Classes', icon: Video, href: '/dashboard/teacher/adult-education/live-classes' },
    )
  } else if (role === 'admin') {
    links.push(
      { label: 'Manage Adult Videos', icon: MonitorPlay, href: '/dashboard/admin/adult-education/video-classes' },
      { label: 'Manage Adult Assignments', icon: FileText, href: '/dashboard/admin/adult-education/assignments' },
      { label: 'Manage Adult Saved Sessions', icon: BookMarked, href: '/dashboard/admin/adult-education/saved-sessions' },
      { label: 'Manage Adult Live Classes', icon: Video, href: '/dashboard/admin/adult-education/live-classes' },
    )
  }

  const groups: SidebarGroup[] = SIDEBAR_GROUPS.map((group) => ({
    ...group,
    links: links.filter((link) => getSidebarGroupId(link) === group.id),
  })).filter((group) => group.links.length > 0)
  const isLinkActive = (link: SidebarLink) => pathname === link.href || pathname.startsWith(`${link.href}/`)

  const handleSignOut = async () => {
    const supabase = createClient()
    await supabase.auth.signOut()
    window.location.href = '/auth/signin'
  }

  return (
    <aside
      className={cn(
        "dashboard-sidebar sidebar-surface relative isolate w-72 flex flex-col h-dvh text-slate-700 border-r border-slate-200 shadow-xl shadow-slate-900/5 z-50 transition-all duration-300 overflow-y-auto shrink-0",
        config.color,
        "fixed lg:static top-0 left-0",
        isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
      )}
    >
      <div aria-hidden="true" className="sidebar-wave-field pointer-events-none absolute inset-0 overflow-hidden">
        <span className="sidebar-wave sidebar-wave-blue" />
        <span className="sidebar-wave sidebar-wave-green" />
        <span className="sidebar-wave sidebar-wave-red" />
      </div>

      <div className="relative z-10 flex min-h-full flex-col">
        <div className="px-5 pt-6 pb-4">
          <div className="mb-7 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-blue-50 via-emerald-50 to-rose-50 shadow-sm">
                {role === 'super-admin' ? (
                  <Shield className="h-6 w-6 text-indigo-700" />
                ) : schoolInfo?.logoUrl ? (
                  <img
                    src={schoolInfo.logoUrl}
                    alt={schoolInfo.name || 'School Logo'}
                    className="h-full w-full object-cover"
                    onError={(event) => {
                      (event.target as HTMLImageElement).src = '/logo.svg'
                    }}
                  />
                ) : (
                  <GraduationCap className="h-6 w-6 text-blue-700" />
                )}
              </div>
              <div className="overflow-hidden leading-tight">
                <h2 className="truncate text-sm font-extrabold tracking-tight text-slate-950">
                  {role === 'super-admin' ? 'Super Admin' : schoolInfo?.name || 'EL Learners'}
                </h2>
                <p className="truncate pt-1 text-xs font-medium text-slate-500">
                  {role === 'super-admin' ? 'Global administration' : role === 'admin' ? (
                    adminRoleInfo?.level === 'PRIMARY_ADMIN' ? 'Primary Admin' :
                    adminRoleInfo?.level === 'VICE_PRINCIPAL_ACADEMICS' ? 'VP Academics' :
                    adminRoleInfo?.level === 'VICE_PRINCIPAL_ADMIN' ? 'VP Admin' :
                    adminRoleInfo?.level === 'HOD_SCIENCE' ? 'HOD Science' :
                    adminRoleInfo?.level === 'HOD_ARTS' ? 'HOD Arts' :
                    adminRoleInfo?.level === 'HOD_COMMERCIAL' ? 'HOD Commercial' : 'School Admin'
                  ) : `${role[0].toUpperCase()}${role.slice(1)} workspace`}
                </p>
              </div>
            </div>

            {onClose && (
              <button
                onClick={onClose}
                className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
                aria-label="Close Navigation"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>

          <nav aria-label="Dashboard" className="space-y-1.5">
            {groups.map((group) => {
              const groupIsActive = group.links.some(isLinkActive)
              const expanded = openGroups[group.id] ?? groupIsActive
              const GroupIcon = group.icon
              const panelId = `sidebar-group-${role}-${group.id}`
              return (
                <section key={group.id}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={panelId}
                    aria-label={`${group.label}, ${group.links.length} items`}
                    onClick={() => setOpenGroups((current) => ({ ...current, [group.id]: !expanded }))}
                    className={cn(
                      'sidebar-nav-hover group flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold transition-colors',
                      groupIsActive ? 'text-slate-950' : 'text-slate-600 hover:bg-white/70 hover:text-slate-950',
                    )}
                  >
                    <GroupIcon className={cn('h-4 w-4 shrink-0', groupIsActive ? 'text-blue-700' : 'text-slate-400 group-hover:text-blue-700')} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{group.label}</span>
                    <span className="text-xs font-medium tabular-nums text-slate-400">{group.links.length}</span>
                    <ChevronDown className={cn('h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200', expanded && 'rotate-180')} aria-hidden="true" />
                  </button>
                  <ul id={panelId} hidden={!expanded} className="ml-5 mt-1 space-y-1 border-l border-slate-200 pl-3">
                    {group.links.map((link) => {
                      const isActive = isLinkActive(link)
                      return (
                        <li key={link.href}>
                          <Link
                            href={link.href}
                            onClick={onClose}
                            aria-current={isActive ? 'page' : undefined}
                            className={cn(
                              'sidebar-nav-hover group flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors',
                              isActive
                                ? config.activeColor
                                : 'text-slate-600 hover:bg-white/80 hover:text-slate-950',
                            )}
                          >
                            <link.icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-current' : 'text-slate-400 group-hover:text-blue-700')} aria-hidden="true" />
                            <span className="min-w-0 truncate">{link.label}</span>
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )
            })}
          </nav>
        </div>

        <div className="sticky bottom-0 z-20 mt-auto border-t border-slate-200 bg-white/95 px-5 pt-3 pb-5 shadow-[0_-8px_20px_-16px_rgba(15,23,42,0.35)] backdrop-blur-md dark:border-slate-700 dark:bg-slate-950/95">
          <div className="rounded-2xl border border-slate-300 bg-white p-4 shadow-lg shadow-slate-900/10 dark:border-slate-600 dark:bg-slate-900">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white shadow-sm ring-1 ring-blue-800 dark:bg-blue-500 dark:ring-blue-300">
                {role[0].toUpperCase()}
              </div>
              <div className="min-w-0 overflow-hidden">
                <p className="truncate text-sm font-extrabold capitalize text-slate-950 dark:text-white">{role.replace('-', ' ')} account</p>
                <p className="truncate text-xs font-semibold text-slate-600 dark:text-slate-300">EL Learners workspace</p>
              </div>
            </div>
            <Button
              variant="ghost"
              onClick={handleSignOut}
              className="relative z-10 h-11 w-full justify-start rounded-xl border border-rose-700 bg-rose-700 px-3 text-sm font-extrabold text-white shadow-md shadow-rose-900/15 hover:border-rose-800 hover:bg-rose-800 hover:text-white focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 dark:border-rose-500 dark:bg-rose-600 dark:text-white dark:hover:border-rose-400 dark:hover:bg-rose-500"
            >
              <LogOut className="mr-3 h-4 w-4" /> Sign out
            </Button>
          </div>
        </div>
      </div>
    </aside>
  )
}
