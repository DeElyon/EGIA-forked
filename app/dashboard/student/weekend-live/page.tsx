'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Video } from 'lucide-react'
import DashboardLayout from '@/components/layout/dashboard-layout'
import { Card, CardContent } from '@/components/ui/card'
import { getAdultClasses } from '@/app/actions/adult-education'
import { LiveSessionChat } from '@/components/live-sessions/LiveSessionChat'
import { LiveStreamPlayer } from '@/components/live-sessions/LiveStreamPlayer'
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription'

type LiveClass = { id: string; title: string; description: string | null; url: string | null; scheduledAt: Date | string | null; streamStatus: string }

export default function WeekendLivePage() {
  const [sessions, setSessions] = useState<LiveClass[]>([])
  const [selected, setSelected] = useState<LiveClass | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const load = useCallback(async () => {
    try {
      const rows = await getAdultClasses('WEEKEND_LIVE') as LiveClass[]
      const available = rows.filter((row) => row.streamStatus !== 'ENDED')
      setSessions(available)
      setSelected((current) => available.find((row) => row.id === current?.id) || available.find((row) => row.streamStatus === 'LIVE') || available[0] || null)
      setLoadError('')
    } catch (error) {
      setSessions([]); setSelected(null)
      setLoadError(error instanceof Error ? error.message : 'Weekend live classes are unavailable.')
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  useRealtimeSubscription('adult_education_classes', () => { void load() })

  return <DashboardLayout role="student"><main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-semibold text-cyan-700">Weekend classes</p><h1 className="mt-1 text-3xl font-black tracking-tight text-slate-950">Watch together. Learn together.</h1><p className="mt-2 max-w-xl text-sm leading-6 text-slate-600">Join your teacher’s live camera stream and talk with your class.</p></div><button onClick={() => { setLoading(true); void load() }} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold"><RefreshCw className="size-4" /> Refresh</button></header>
    {loading ? <div className="grid min-h-80 place-items-center"><RefreshCw className="size-7 animate-spin text-fuchsia-700" /></div> : sessions.length === 0 ? <Card><CardContent className="grid min-h-72 place-items-center text-center"><div>{loadError ? <p role="alert" className="max-w-lg text-sm text-rose-700">{loadError}</p> : <><Video className="mx-auto size-10 text-slate-400" /><h2 className="mt-4 text-lg font-bold">No weekend streams yet</h2><p className="mt-1 text-sm text-slate-500">Your teachers’ upcoming live classes will appear here.</p></>}</div></CardContent></Card> : <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <section className="space-y-4">{selected && <Card className="overflow-hidden"><CardContent className="p-4 sm:p-5"><LiveStreamPlayer sessionId={selected.id} title={selected.title} isLive={selected.streamStatus === 'LIVE'} /><div className="mx-auto max-w-md py-4"><h2 className="text-xl font-bold">{selected.title}</h2><p className="mt-2 text-sm leading-6 text-slate-600">{selected.description || 'A live class from your school.'}</p></div></CardContent></Card>}{selected?.streamStatus === 'LIVE' && <LiveSessionChat sessionId={selected.id} />}</section>
      <aside className="space-y-3"><h2 className="text-sm font-bold text-slate-700">Your class line-up</h2>{sessions.map((item) => <button key={item.id} onClick={() => setSelected(item)} className={`w-full rounded-2xl border p-4 text-left transition-colors ${selected?.id === item.id ? 'border-fuchsia-500 bg-fuchsia-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}><span className={`text-[11px] font-bold ${item.streamStatus === 'LIVE' ? 'text-rose-700' : 'text-slate-500'}`}>{item.streamStatus === 'LIVE' ? '● LIVE NOW' : item.scheduledAt ? new Date(item.scheduledAt).toLocaleString() : 'Scheduled'}</span><span className="mt-1 block font-semibold text-slate-900">{item.title}</span>{item.description && <span className="mt-1 line-clamp-2 block text-xs text-slate-600">{item.description}</span>}</button>)}</aside>
    </div>}
  </main></DashboardLayout>
}
