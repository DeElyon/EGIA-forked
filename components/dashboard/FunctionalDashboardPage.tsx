'use client'

import React, { useState, useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Download,
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  ChevronRight,
  ShieldCheck,
  Loader2,
  X,
  Printer,
  Users,
  GraduationCap,
  BookOpen,
  Activity,
  Award,
  FileText,
  Bell,
  Calendar,
  CreditCard,
  TrendingUp,
} from 'lucide-react'
import { downloadCsv } from '@/lib/download-csv'

type Role = 'admin' | 'teacher' | 'parent' | 'student' | 'super-admin'

interface FunctionalDashboardProps {
  role: Role
  title: string
  subtitle?: string
  icon: React.ElementType
  stats?: Array<{
    label: string
    value: string | number
    icon: React.ElementType
    color: string
    bg: string
  }>
  recentItems?: Array<{
    id: string
    title: string
    description?: string
    status?: string
    date?: string
    amount?: string
  }>
  quickActions?: Array<{
    label: string
    href: string
    icon: React.ElementType
    color: string
  }>
  onExport?: () => void
}

export function FunctionalDashboardPage({
  role,
  title,
  subtitle,
  icon: Icon,
  stats,
  recentItems,
  quickActions,
  onExport,
}: FunctionalDashboardProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [activeTab, setActiveTab] = useState('overview')
  const [searchParamsRaw] = useSearchParams()
  const searchParams = searchParamsRaw as any

  // Initialize from search params if provided
  useEffect(() => {
    const tab = searchParams.get('tab')
    if (tab && ['overview', 'activity', 'actions', 'reports'].includes(tab)) {
      setActiveTab(tab)
    }
  }, [searchParams])

  const defaultStats = stats || [
    { label: 'Total Records', value: 0, icon: Activity, color: 'text-blue-600', bg: 'bg-blue-50' },
    { label: 'Active Items', value: 0, icon: CheckCircle2, color: 'text-emerald-600', bg: 'bg-emerald-50' },
    { label: 'Pending Items', value: 0, icon: Clock, color: 'text-amber-600', bg: 'bg-amber-50' },
    { label: 'Completed', value: 0, icon: Award, color: 'text-purple-600', bg: 'bg-purple-50' },
  ]

  const defaultRecent = recentItems || []

  const defaultQuickActions = quickActions || [
    { label: 'Add New', href: '#', icon: Bell, color: 'text-blue-600' },
    { label: 'View All', href: '#', icon: Users, color: 'text-emerald-600' },
    { label: 'Reports', href: '#', icon: BookOpen, color: 'text-purple-600' },
  ]

  const filteredRecent = defaultRecent.filter((item) => {
    const term = searchQuery.toLowerCase()
    return (
      item.title.toLowerCase().includes(term) ||
      (item.description || '').toLowerCase().includes(term) ||
      (item.status || '').toLowerCase().includes(term)
    )
  })

  const getStatusBadge = (status?: string) => {
    if (!status) return <span className="text-xs font-bold text-slate-400">—</span>
    const s = status.toLowerCase()
    if (s === 'success' || s === 'approved' || s === 'paid' || s === 'active' || s === 'completed') {
      return <Badge className="bg-emerald-100 text-emerald-800 border-none font-black flex items-center gap-1 py-1 px-3 rounded-lg"><CheckCircle2 className="w-3 h-3" /> {status}</Badge>
    }
    if (s === 'pending') {
      return <Badge className="bg-amber-100 text-amber-800 border-none font-black flex items-center gap-1 py-1 px-3 rounded-lg"><Clock className="w-3 h-3" /> {status}</Badge>
    }
    if (s === 'failed' || s === 'rejected' || s === 'inactive') {
      return <Badge className="bg-red-100 text-red-800 border-none font-black flex items-center gap-1 py-1 px-3 rounded-lg"><AlertCircle className="w-3 h-3" /> {status}</Badge>
    }
    return <Badge className="bg-slate-100 text-slate-800 border-none font-black flex items-center gap-1 py-1 px-3 rounded-lg">{status}</Badge>
  }

  const handleExport = () => {
    if (onExport) {
      onExport()
      return
    }
    downloadCsv(`${title.toLowerCase().replace(/\s+/g, '-')}-export.csv`, [
      ['ID', 'Title', 'Description', 'Status', 'Date', 'Amount'],
      ...defaultRecent.map((item) => [
        item.id,
        item.title,
        item.description || '',
        item.status || '',
        item.date || '',
        item.amount || '',
      ]),
    ])
  }

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto space-y-10 min-h-screen">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-400 text-xs font-bold uppercase tracking-widest mb-2">
            <Icon className="w-3.5 h-3.5" /> {role.charAt(0).toUpperCase() + role.slice(1)} Portal
          </div>
          <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-slate-900 mb-2">{title}</h1>
          {subtitle && <p className="text-slate-500 font-medium">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-3">
          {onExport && (
            <Button onClick={handleExport} className="h-11 rounded-xl font-bold flex items-center gap-2">
              <Download className="w-4 h-4" /> Export CSV
            </Button>
          )}
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {defaultStats.map((stat, i) => (
          <Card key={i} className="border-none shadow-2xl rounded-[2rem] p-6">
            <CardContent className="p-0 pt-6 pb-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">{stat.label}</p>
                  <p className="text-2xl font-black text-slate-900">{stat.value}</p>
                </div>
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${stat.bg} ${stat.color}`}>
                  <stat.icon className="w-5 h-5" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-2 mb-6">
        {['overview', 'activity', 'actions', 'reports'].map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm font-bold transition-all ${
              activeTab === tab
                ? 'bg-blue-600 text-white rounded-xl shadow-md shadow-blue-600/20'
                : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl'
            }`}
          >
            {tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <section className="bg-white border border-slate-200 rounded-[2rem] shadow-xl p-6">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-bold text-slate-900">Overview</h3>
            <p className="text-xs text-slate-500">Real-time summary of your {role} activities.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <Card className="border-none shadow-sm p-6">
              <CardHeader className="p-0 pb-4">
                <CardTitle className="text-xs font-bold text-slate-500 uppercase">Total Activity</CardTitle>
              </CardHeader>
              <CardContent className="p-0 pt-2">
                <p className="text-3xl font-black text-slate-900">{defaultStats[0]?.value}</p>
              </CardContent>
            </Card>
            <Card className="border-none shadow-sm p-6">
              <CardHeader className="p-0 pb-4">
                <CardTitle className="text-xs font-bold text-slate-500 uppercase">Active Items</CardTitle>
              </CardHeader>
              <CardContent className="p-0 pt-2">
                <p className="text-3xl font-black text-emerald-600">{defaultStats[1]?.value}</p>
              </CardContent>
            </Card>
            <Card className="border-none shadow-sm p-6">
              <CardHeader className="p-0 pb-4">
                <CardTitle className="text-xs font-bold text-slate-500 uppercase">Pending</CardTitle>
              </CardHeader>
              <CardContent className="p-0 pt-2">
                <p className="text-3xl font-black text-amber-600">{defaultStats[2]?.value}</p>
              </CardContent>
            </Card>
          </div>
        </section>
      )}

      {activeTab === 'activity' && (
        <section className="bg-white border border-slate-200 rounded-[2rem] shadow-xl p-6">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-bold text-slate-900">Recent Activity</h3>
            <div className="relative w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <Input
                placeholder="Search activity..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 h-10 rounded-xl border-slate-200 text-sm"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/50 border-b border-slate-100 text-slate-400 uppercase font-black text-[10px] tracking-wider">
                  <th className="p-4">ID</th>
                  <th className="p-4">Title</th>
                  <th className="p-4">Description</th>
                  <th className="p-4">Status</th>
                  <th className="p-4">Date</th>
                  <th className="p-4 text-right">Amount</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {filteredRecent.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-12 text-center text-slate-400 font-bold italic">
                      No recent activity found.
                    </td>
                  </tr>
                ) : (
                  filteredRecent.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="p-4 font-mono text-xs text-slate-400 uppercase">{item.id}</td>
                      <td className="p-4 font-black text-slate-900 text-sm">{item.title}</td>
                      <td className="p-4 text-slate-500 text-sm">{item.description || '—'}</td>
                      <td className="p-4">{getStatusBadge(item.status)}</td>
                      <td className="p-4 text-slate-500 text-sm">{item.date ? new Date(item.date).toLocaleDateString() : '—'}</td>
                      <td className="p-4 font-black text-slate-900 text-sm">{item.amount ? `NGN ${item.amount}` : '—'}</td>
                      <td className="p-4 text-right">
                        <Button size="sm" className="h-8 px-3 text-xs" variant="outline">
                          <ChevronRight className="w-3 h-3" />
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'actions' && (
        <section className="bg-white border border-slate-200 rounded-[2rem] shadow-xl p-6">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-bold text-slate-900">Quick Actions</h3>
            <p className="text-xs text-slate-500">Common tasks for {role} users.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {defaultQuickActions.map((action, i) => (
              <Button
                key={i}
                onClick={() => {
                  if (action.href && action.href !== '#') {
                    window.location.href = action.href
                  }
                }}
                className={`w-full flex items-center gap-3 h-12 rounded-xl font-bold border-2 border-slate-200 bg-white hover:bg-slate-50 ${
                  action.color
                } text-left`}
              >
                <action.icon className="w-4 h-4" /> {action.label}
              </Button>
            ))}
          </div>
        </section>
      )}

      {activeTab === 'reports' && (
        <section className="bg-white border border-slate-200 rounded-[2rem] shadow-xl p-6">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-bold text-slate-900">Reports</h3>
            <p className="text-xs text-slate-500">Generate and download reports.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <Card className="border-none p-6">
              <CardContent className="p-0 pt-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-bold text-slate-900">Activity Report</h4>
                    <p className="text-xs text-slate-500">Download recent activity as CSV</p>
                  </div>
                  <Button onClick={handleExport} size="sm" className="h-9 px-3">
                    <Download className="w-3 h-3" /> Download
                  </Button>
                </div>
              </CardContent>
            </Card>
            <Card className="border-none p-6">
              <CardContent className="p-0 pt-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-bold text-slate-900">Summary Stats</h4>
                    <p className="text-xs text-slate-500">View key metrics overview</p>
                  </div>
                  <Button onClick={() => setActiveTab('overview')} size="sm" className="h-9 px-3">
                    <TrendingUp className="w-3 h-3" /> View
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </section>
      )}
    </div>
  )
}
