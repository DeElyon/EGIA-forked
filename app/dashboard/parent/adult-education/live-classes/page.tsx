'use client'

import React, { useCallback, useState, useEffect } from 'react'
import DashboardLayout from '@/components/layout/dashboard-layout'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Loader2, Video, Calendar } from 'lucide-react'
import { checkWeeklyPaymentStatus, getAdultClasses } from '@/app/actions/adult-education'
import PaymentLock from '@/components/adult-education/payment-lock'
import { LiveSessionChat } from '@/components/live-sessions/LiveSessionChat'
import { LiveStreamPlayer } from '@/components/live-sessions/LiveStreamPlayer'
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription'

export default function AdultLiveClassesPage() {
  const [loading, setLoading] = useState(true)
  const [isPaid, setIsPaid] = useState(false)
  const [lockReason, setLockReason] = useState('')
  const [classes, setClasses] = useState<any[]>([])

  const load = useCallback(async () => {
    try {
      const status = await checkWeeklyPaymentStatus()
      setIsPaid(status.isPaid)
      if (!status.isPaid) {
        setLockReason(status.reason || '')
        setClasses([])
      } else {
        const list = await getAdultClasses('LIVE')
        setClasses(list || [])
      }
    } catch (error) {
      setIsPaid(false)
      setLockReason(error instanceof Error ? error.message : 'Live sessions are unavailable.')
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  useRealtimeSubscription('adult_education_classes', () => { void load() })

  return (
    <DashboardLayout role="parent">
      <div className="p-8 max-w-7xl mx-auto space-y-10 min-h-screen">
        <div>
          <h1 className="text-4xl font-black text-slate-900 tracking-tight mb-2">Adult Live Online Classes</h1>
          <p className="text-slate-500 font-medium text-lg">Join active live tutoring sessions and interact with your teacher in real-time.</p>
        </div>

        {loading ? (
          <div className="p-24 text-center">
            <Loader2 className="w-12 h-12 animate-spin text-amber-500 mx-auto mb-4" />
            <p className="text-slate-400 font-bold uppercase tracking-widest text-xs">Awaiting broadcast...</p>
          </div>
        ) : !isPaid ? (
          <PaymentLock reason={lockReason} />
        ) : (
          <div className="space-y-8">
            {classes.length === 0 ? (
              <div className="p-20 bg-white rounded-[2.5rem] border border-slate-100 text-center text-slate-400">
                <Video className="w-12 h-12 text-slate-300 mx-auto mb-4 animate-pulse" />
                <p className="font-black text-lg">No active live streams or video classes scheduled.</p>
                <p className="text-sm font-medium mt-1">Schedules will appear here once live links are posted.</p>
              </div>
            ) : (
              classes.map((cls) => (
                <div key={cls.id} className="space-y-4">
                  <Card className="border-none shadow-xl shadow-slate-100 rounded-3xl bg-white p-8">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6">
                      <div className="space-y-3">
                        <Badge className="bg-red-100 text-red-800 border-none font-black text-[10px] tracking-wide rounded uppercase px-2.5 py-1">
                          LIVE LECTURE
                        </Badge>
                        <h3 className="text-xl font-black text-slate-900">{cls.title}</h3>
                        <p className="text-slate-500 text-sm font-semibold leading-relaxed">{cls.description}</p>

                        <div className="flex items-center gap-2 text-[10px] text-slate-400 font-bold">
                          <Calendar className="w-3.5 h-3.5" />
                          <span>
                            Scheduled: {new Date(cls.createdAt).toLocaleDateString()} at{' '}
                            {new Date(cls.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      </div>

                      {cls.streamStatus !== 'LIVE' && <p className="text-sm font-semibold text-slate-500">The teacher will appear here when class begins.</p>}
                    </div>
                  </Card>

                  {cls.streamStatus === 'LIVE' && <div className="grid items-start gap-4 xl:grid-cols-[minmax(18rem,27rem)_minmax(18rem,1fr)]"><LiveStreamPlayer sessionId={cls.id} title={cls.title} isLive /><LiveSessionChat sessionId={cls.id} /></div>}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
