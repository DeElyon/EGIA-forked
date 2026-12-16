'use client'

import React, { useState, useEffect } from 'react'
import DashboardLayout from '@/components/layout/dashboard-layout'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Loader2, Video, Plus, Radio } from 'lucide-react'
import { createAdultClass, getAdultClasses, getCurrentUserRole } from '@/app/actions/adult-education'
import { setLiveSessionStatus } from '@/app/actions/live-sessions'
import { toast } from 'sonner'
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription'
import { LiveSessionChat } from '@/components/live-sessions/LiveSessionChat'
import { LiveStreamPlayer } from '@/components/live-sessions/LiveStreamPlayer'

export default function TeacherManageLiveClassesPage() {
  const [loading, setLoading] = useState(true)
  const [classes, setClasses] = useState<any[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [userRole, setUserRole] = useState<'admin' | 'teacher'>('teacher')

  // Form states
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [classType, setClassType] = useState<'LIVE' | 'WEEKEND_LIVE'>('LIVE')
  const [scheduledAt, setScheduledAt] = useState('')

  const loadData = async () => {
    try {
      const r = await getCurrentUserRole()
      setUserRole(r)
      const [adult, weekend] = await Promise.all([getAdultClasses('LIVE'), getAdultClasses('WEEKEND_LIVE')])
      setClasses([...adult, ...weekend])
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])
  useRealtimeSubscription('adult_education_classes', () => { void loadData() })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title) return toast.error('Enter a class title.')

    setSubmitting(true)
    try {
      await createAdultClass({
        title,
        description,
        type: classType,
        scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
      })
      toast.success('Adult Education Live Class scheduled successfully!')
      setTitle('')
      setDescription('')
      setScheduledAt('')
      await loadData()
    } catch (err: any) {
      toast.error(err.message || 'Failed to schedule live class')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <DashboardLayout role={userRole}>
      <div className="p-8 max-w-7xl mx-auto space-y-10 min-h-screen">
        <div>
          <h1 className="text-4xl font-black text-slate-900 tracking-tight mb-2">Manage Live Classes</h1>
          <p className="text-slate-500 font-medium text-lg">Schedule a class, then go live from your camera when it is time to teach.</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
          {/* Create Live Class Form */}
          <Card className="border-none shadow-2xl shadow-slate-200 rounded-[2.5rem] bg-white overflow-hidden h-fit">
            <CardHeader className="bg-slate-900 text-white p-8">
              <CardTitle className="text-lg font-black flex items-center gap-2">
                <Video className="w-5 h-5 text-amber-500" /> Schedule Live Class
              </CardTitle>
              <CardDescription className="text-slate-400">Your camera streams directly to enrolled learners.</CardDescription>
            </CardHeader>
            <CardContent className="p-8">
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1">
                  <Label htmlFor="live-class-type" className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">Audience</Label>
                  <select id="live-class-type" value={classType} onChange={(event) => setClassType(event.target.value as 'LIVE' | 'WEEKEND_LIVE')} className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm">
                    <option value="LIVE">Adult Education</option><option value="WEEKEND_LIVE">Student weekend class</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="live-class-time" className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">Start time (optional)</Label>
                  <Input id="live-class-time" type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} className="h-11 rounded-xl border-slate-200" />
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">Session Title</Label>
                  <Input
                    placeholder="e.g. Live Q&A - Vocabulary Exercises"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    className="h-11 rounded-xl border-slate-200"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px] font-black uppercase text-slate-400 tracking-widest ml-1">Class Description</Label>
                  <textarea
                    placeholder="Describe the topics and schedule parameters of this upcoming live stream class..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full min-h-[80px] p-3 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={submitting}
                  className="w-full bg-slate-900 hover:bg-slate-800 text-white h-12 rounded-xl font-black text-xs flex items-center justify-center gap-2 mt-4"
                >
                  {submitting ? <Loader2 className="animate-spin w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  SCHEDULE CLASS
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Live Classes List */}
          <div className="lg:col-span-2 space-y-6">
            <h3 className="text-xl font-black text-slate-900 ml-2">Scheduled Live Classes</h3>
            {loading ? (
              <div className="p-12 text-center">
                <Loader2 className="w-8 h-8 animate-spin text-amber-500 mx-auto" />
              </div>
            ) : classes.length === 0 ? (
              <div className="p-16 bg-white border border-slate-100 rounded-[2.5rem] text-center text-slate-400">
                <p className="font-black text-lg">No live classes scheduled yet.</p>
                <p className="text-sm font-medium mt-1">Use the scheduler panel to create your first live online class.</p>
              </div>
            ) : (
              <div className="space-y-6">
                {classes.map((cls) => (
                  <div key={cls.id} className="space-y-3">
                    <Card className="border-none shadow-xl shadow-slate-100 rounded-3xl bg-white p-6">
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                        <div className="space-y-2 flex-1">
                          <Badge className={`${cls.streamStatus === 'LIVE' ? 'bg-red-100 text-red-800' : 'bg-indigo-100 text-indigo-800'} border-none font-black text-[9px] tracking-wide rounded uppercase px-2 py-0.5`}>
                            {cls.streamStatus === 'LIVE' ? 'LIVE NOW' : cls.type === 'WEEKEND_LIVE' ? 'WEEKEND CLASS' : 'SCHEDULED'}
                          </Badge>
                          <h4 className="font-black text-slate-900 leading-snug">{cls.title}</h4>
                          {cls.scheduledAt && <p className="text-xs text-slate-500">Starts {new Date(cls.scheduledAt).toLocaleString()}</p>}
                          <p className="text-slate-500 text-xs font-semibold leading-relaxed">{cls.description}</p>
                        </div>

                        <button type="button" onClick={async () => {
                          try { await setLiveSessionStatus(cls.id, cls.streamStatus === 'LIVE' ? 'ENDED' : 'LIVE'); toast.success(cls.streamStatus === 'LIVE' ? 'Stream ended.' : 'You are live.'); await loadData() }
                          catch (error) { toast.error(error instanceof Error ? error.message : 'Could not update stream status.') }
                        }} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-xs font-bold">
                          <Radio className="size-4" />{cls.streamStatus === 'LIVE' ? 'End stream' : 'Go live'}
                        </button>
                      </div>
                    </Card>

                    {cls.streamStatus === 'LIVE' && <div className="grid items-start gap-4 xl:grid-cols-[minmax(18rem,27rem)_minmax(18rem,1fr)]"><LiveStreamPlayer sessionId={cls.id} title={cls.title} isLive host /><LiveSessionChat sessionId={cls.id} /></div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  )
}
