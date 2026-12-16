'use client'

import { FormEvent, useCallback, useEffect, useState } from 'react'
import { MessageCircle, Send } from 'lucide-react'
import { toast } from 'sonner'
import { getLiveSessionMessages, postLiveSessionMessage } from '@/app/actions/live-sessions'
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription'

type Message = { id: string; userName: string; userRole: string; content: string; createdAt: Date | string }

export function LiveSessionChat({ sessionId }: { sessionId: string }) {
  const [messages, setMessages] = useState<Message[]>([])
  const [content, setContent] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    try { setMessages(await getLiveSessionMessages(sessionId) as Message[]) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Live chat is unavailable.') }
  }, [sessionId])

  useEffect(() => { void load() }, [load])
  useRealtimeSubscription('live_session_messages', () => { void load() }, { filter: `live_session_id=eq.${sessionId}` })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!content.trim() || busy) return
    setBusy(true)
    try {
      const inserted = await postLiveSessionMessage(sessionId, content)
      setMessages((previous) => [...previous.filter((message) => message.id !== inserted.id), inserted as Message].slice(-100))
      setContent('')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Message could not be sent.') }
    finally { setBusy(false) }
  }

  return <section className="flex min-h-[25rem] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
    <header className="flex items-center gap-2 border-b border-slate-100 px-4 py-3"><MessageCircle className="size-4 text-fuchsia-700" /><h3 className="text-sm font-bold">Live chat</h3><span className="ml-auto text-xs text-slate-500">{messages.length} recent</span></header>
    <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
      {messages.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">Say hello when the stream starts.</p> : messages.map((message) => <article key={message.id} className="text-sm"><div className="flex items-baseline gap-2"><strong className="text-slate-800">{message.userName}</strong><span className="text-[10px] text-slate-400">{message.userRole.toLowerCase()}</span><time className="ml-auto text-[10px] text-slate-400">{new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div><p className="mt-1 break-words text-slate-700">{message.content}</p></article>)}
    </div>
    <form onSubmit={submit} className="flex gap-2 border-t border-slate-100 p-3">
      <label htmlFor={`live-chat-${sessionId}`} className="sr-only">Write a live chat message</label>
      <input id={`live-chat-${sessionId}`} value={content} onChange={(event) => setContent(event.target.value)} maxLength={500} placeholder="Write a message…" className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-600" />
      <button disabled={busy || !content.trim()} className="grid size-10 place-items-center rounded-xl bg-fuchsia-700 text-white disabled:opacity-50" aria-label="Send message"><Send className="size-4" /></button>
    </form>
  </section>
}
