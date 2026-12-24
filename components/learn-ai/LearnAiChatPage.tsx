'use client'

import { FormEvent, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, BookOpenCheck, Bot, CircleHelp, ClipboardList, LoaderCircle, MessageSquare, RotateCcw, Send, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { loadLearnAiHistory, saveLearnAiHistory } from '@/lib/learn-ai-history'

type Message = { role: 'user' | 'assistant'; content: string; timestamp?: string }
type Balance = { daily_remaining: number; paid_remaining: number; reset_at: string }

const packages = [
  { id: 'starter', tokens: 35, price: '5,200' },
  { id: 'standard', tokens: 50, price: '6,800' },
  { id: 'plus', tokens: 75, price: '8,000' },
  { id: 'maximum', tokens: 100, price: '10,400' },
] as const

const prompts = [
  { icon: BookOpenCheck, label: 'Understand a topic', prompt: 'Explain a difficult topic in simple steps, then check my understanding.' },
  { icon: ClipboardList, label: 'Plan a lesson', prompt: 'Help me plan a clear lesson or study session with a short activity.' },
  { icon: CircleHelp, label: 'Practise a subject', prompt: 'Give me three practice questions and explain each answer.' },
]

export function LearnAiChatPage() {
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [balance, setBalance] = useState<Balance | null>(null)
  const [isSending, setIsSending] = useState(false)
  const [isBuying, setIsBuying] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [userId, setUserId] = useState('')
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    fetch('/api/learn-ai/chat', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || 'Learn AI is unavailable.')
        if (active) {
          setBalance(result)
          if (typeof result.user_id === 'string') {
            setUserId(result.user_id)
            setMessages(loadLearnAiHistory(result.user_id))
          }
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          const message = requestError instanceof Error ? requestError.message : 'Learn AI is unavailable.'
          setError(message)
          toast.error(message)
        }
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!userId) return
    saveLearnAiHistory(userId, messages)
    const expiry = window.setTimeout(() => setMessages([]), 24 * 60 * 60 * 1000)
    return () => window.clearTimeout(expiry)
  }, [messages, userId])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages, isSending])

  const sendMessage = async (content = input) => {
    const text = content.trim()
    if (!text || isSending) return

    const nextMessages = [...messages, { role: 'user' as const, content: text, timestamp: new Date().toISOString() }].slice(-10)
    setMessages(nextMessages)
    setInput('')
    setError('')
    setIsSending(true)
    try {
      const response = await fetch('/api/learn-ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextMessages,
          appContext: typeof window === 'undefined' ? undefined : {
            page: window.location.pathname.slice(0, 120),
            viewport: window.innerWidth < 640 ? 'small' : window.innerWidth < 1024 ? 'medium' : 'large',
            input: window.matchMedia('(pointer: coarse)').matches ? 'touch' : 'keyboard-or-pointer',
            locale: navigator.language.slice(0, 24),
          },
        }),
      })
      const result = await response.json()
      if (!response.ok) {
        if (typeof result.daily_remaining === 'number' && typeof result.paid_remaining === 'number') {
          setBalance({
            daily_remaining: result.daily_remaining,
            paid_remaining: result.paid_remaining,
            reset_at: result.reset_at || '',
          })
        }
        throw new Error(result.error || 'Learn AI could not answer.')
      }
      setMessages((current) => [...current, { role: 'assistant' as const, content: result.answer, timestamp: new Date().toISOString() }].slice(-10))
      setBalance(result)
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : 'Learn AI could not answer.'
      setMessages((current) => current.at(-1)?.role === 'user' && current.at(-1)?.content === text ? current.slice(0, -1) : current)
      setInput(text)
      setError(message)
      toast.error(message)
    } finally {
      setIsSending(false)
    }
  }

  const submitMessage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void sendMessage()
  }

  const buyPackage = async (packageId: string) => {
    setIsBuying(packageId)
    setError('')
    try {
      const response = await fetch('/api/learn-ai/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packageId }),
      })
      const result = await response.json()
      if (!response.ok || !result.checkoutUrl) throw new Error(result.error || 'Could not start checkout.')
      window.location.assign(result.checkoutUrl)
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : 'Could not start checkout.'
      setError(message)
      toast.error(message)
      setIsBuying(null)
    }
  }

  const resetChat = () => {
    setMessages([])
    setError('')
  }

  return (
    <div className="grid min-h-[min(72vh,52rem)] gap-4 lg:gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]">
      <section className="flex min-h-[32rem] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-900/5 sm:min-h-[36rem]">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-emerald-700 text-white">
              <Sparkles className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-bold text-slate-900">Learn AI</h2>
              <p className="text-xs text-slate-500">Learning support shaped by your school guidance</p>
            </div>
          </div>
          <button type="button" onClick={resetChat} disabled={messages.length === 0 || isSending} className="inline-flex min-h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700">
            <RotateCcw className="size-3.5" aria-hidden="true" /> New chat
          </button>
        </header>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5 text-xs sm:px-5">
          <span className="font-semibold text-slate-700">
            {balance ? `${balance.daily_remaining} daily · ${balance.paid_remaining} pack tokens` : 'Loading your token balance…'}
          </span>
          {balance?.reset_at && <span className="text-slate-500">Refreshes {new Date(balance.reset_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>}
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-slate-50/70 p-4 sm:p-5" aria-live="polite">
          {messages.length === 0 && (
            <div className="mx-auto flex max-w-2xl flex-col items-center py-8 text-center sm:py-12">
              <span className="mb-4 grid size-14 place-items-center rounded-2xl bg-emerald-800 text-white shadow-lg shadow-emerald-900/15">
                <Bot className="size-6" aria-hidden="true" />
              </span>
              <h3 className="text-lg font-bold text-slate-900">What would you like to learn?</h3>
              <p className="mt-1 max-w-md text-sm leading-6 text-slate-600">Start with a question or choose a direction. You can refine the answer as you go.</p>
              <div className="mt-6 grid w-full max-w-2xl gap-2.5 sm:grid-cols-3">
                {prompts.map(({ icon: Icon, label, prompt }) => (
                  <button key={label} type="button" onClick={() => void sendMessage(prompt)} disabled={isSending} className="group min-h-24 rounded-xl border border-slate-200 bg-white p-3 text-left transition-colors hover:border-emerald-600 hover:bg-emerald-50/70 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700">
                    <Icon className="mb-3 size-4 text-emerald-800" aria-hidden="true" />
                    <span className="block text-xs font-semibold leading-5 text-slate-800">{label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((message, index) => {
            const time = message.timestamp ? new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
            return (
              <div key={`${message.role}-${index}-${time}`} className={`max-w-[min(46rem,95%)] whitespace-pre-wrap rounded-xl px-4 py-3 text-sm leading-6 flex flex-col gap-1 ${message.role === 'user' ? 'ml-auto bg-emerald-800 text-white' : 'border border-slate-200 bg-white text-slate-800'}`}>
                {message.content}
                <span className={`text-[10px] ${message.role === 'user' ? 'ml-auto text-emerald-400/70' : 'text-slate-400/70'}`}>{time}</span>
              </div>
            )
          })}
          {isSending && <div className="flex items-center gap-2 text-sm text-slate-500"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Thinking…</div>}
          {error && <p role="alert" className="mx-auto max-w-2xl rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
          <div ref={endRef} />
        </div>

        <form onSubmit={submitMessage} className="flex shrink-0 items-end gap-2 border-t border-slate-200 bg-white p-3 sm:p-4">
          <label htmlFor="learn-ai-page-message" className="sr-only">Message Learn AI</label>
            <textarea
            id="learn-ai-page-message"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            maxLength={4000}
            rows={2}
            placeholder="Ask a question… (Enter to send, Shift + Enter for a new line)"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                if (input.trim() && !isSending) void sendMessage()
              }
            }}
            className="min-h-11 min-w-0 flex-1 resize-y rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20"
          />
          <button type="submit" disabled={isSending || !input.trim()} aria-label="Send message" className="grid size-11 shrink-0 place-items-center rounded-lg bg-emerald-800 text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2">
            <Send className="size-4" aria-hidden="true" />
          </button>
        </form>
      </section>

      <aside className="space-y-5 xl:sticky xl:top-5 xl:self-start">
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2">
            <MessageSquare className="size-4 text-emerald-800" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900">Your balance</h2>
          </div>
          <p className="mt-3 text-2xl font-bold text-slate-900">
            {balance ? balance.daily_remaining + balance.paid_remaining : '—'}
            <span className="ml-1 text-sm font-medium text-slate-500">available</span>
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-500">23 free credits refresh every 24 hours. Purchased tokens expire after 30 days.</p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Token packs</h2>
            <ArrowUpRight className="size-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-3 divide-y divide-slate-100">
            {packages.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <div>
                  <p className="text-sm font-semibold text-slate-800">{item.tokens} tokens</p>
                  <p className="text-xs text-slate-500">₦{item.price}</p>
                </div>
                <button type="button" disabled={isBuying !== null} onClick={() => void buyPackage(item.id)} className="min-h-9 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:border-emerald-700 hover:text-emerald-800 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700">
                  {isBuying === item.id ? 'Opening…' : 'Buy'}
                </button>
              </div>
            ))}
          </div>
          <p className="mt-3 border-t border-slate-100 pt-3 text-[11px] leading-5 text-slate-500">Secure one-time online payment. Token pack valid for 30 days.</p>
        </section>
      </aside>
    </div>
  )
}
