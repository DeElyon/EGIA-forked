'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, Maximize, Mic, MicOff, Radio, Signal, Users, Video, Volume2, VolumeX } from 'lucide-react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import { getLiveStreamIdentity } from '@/app/actions/live-sessions'

type Props = { sessionId: string; title: string; isLive: boolean; host?: boolean }
type SignalMessage = { kind: 'join' | 'offer' | 'answer' | 'ice' | 'reaction'; from: string; to: string; data?: RTCSessionDescriptionInit | RTCIceCandidateInit | string; name?: string }

const EMOJIS = ['👏', '❤️', '✨', '🙌']

export function LiveStreamPlayer({ sessionId, title, isLive, host = false }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const localStream = useRef<MediaStream | null>(null)
  const channelRef = useRef<RealtimeChannel | null>(null)
  const peers = useRef(new Map<string, RTCPeerConnection>())
  const waitingViewers = useRef(new Set<string>())
  const identity = useRef<{ userId: string; name: string } | null>(null)
  const [connected, setConnected] = useState(false)
  const [cameraReady, setCameraReady] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const [cameraOn, setCameraOn] = useState(true)
  const [micOn, setMicOn] = useState(true)
  const [muted, setMuted] = useState(true)
  const [viewers, setViewers] = useState(0)
  const [reactions, setReactions] = useState<Array<{ id: number; emoji: string }>>([])

  const send = useCallback((message: SignalMessage) => {
    void channelRef.current?.send({ type: 'broadcast', event: 'signal', payload: message })
  }, [])

  const closePeer = useCallback((id: string) => {
    peers.current.get(id)?.close()
    peers.current.delete(id)
    if (host) setViewers(peers.current.size)
  }, [host])

  const connectViewer = useCallback(async (viewerId: string) => {
    const me = identity.current
    const stream = localStream.current
    if (!me || peers.current.has(viewerId)) return
    if (!stream) { waitingViewers.current.add(viewerId); return }
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
    peers.current.set(viewerId, pc)
    setViewers(peers.current.size)
    stream.getTracks().forEach((track) => pc.addTrack(track, stream))
    pc.onicecandidate = (event) => { if (event.candidate) send({ kind: 'ice', from: me.userId, to: viewerId, data: event.candidate.toJSON() }) }
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected') closePeer(viewerId) }
    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    send({ kind: 'offer', from: me.userId, to: viewerId, data: offer })
  }, [closePeer, send])

  useEffect(() => {
    let disposed = false
    let channel: RealtimeChannel | null = null
    const setup = async () => {
      if (!isLive) return
      try {
        const participant = await getLiveStreamIdentity(sessionId)
        if (disposed) return
        identity.current = { userId: participant.userId, name: participant.name }
        channel = createClient().channel(`live-stream:${sessionId}`, { config: { private: true, broadcast: { self: false } } })
        channelRef.current = channel
        channel.on('broadcast', { event: 'signal' }, async ({ payload }) => {
          const message = payload as SignalMessage
          const me = identity.current
          if (!me || !message || message.from === me.userId) return
          if (message.kind === 'reaction') {
            if (message.to === 'all' && typeof message.data === 'string') {
              const id = Date.now() + Math.random()
              setReactions((items) => [...items.slice(-5), { id, emoji: message.data as string }])
              window.setTimeout(() => setReactions((items) => items.filter((item) => item.id !== id)), 2200)
            }
            return
          }
          if (host && (message.to === me.userId || message.to === 'host') && message.kind === 'join') { await connectViewer(message.from); return }
          if (host && message.to === me.userId && message.kind === 'answer') {
            const pc = peers.current.get(message.from)
            if (pc && message.data) await pc.setRemoteDescription(message.data as RTCSessionDescriptionInit)
            return
          }
          if (host && message.to === me.userId && message.kind === 'ice') {
            const pc = peers.current.get(message.from)
            if (pc && message.data) await pc.addIceCandidate(message.data as RTCIceCandidateInit).catch(() => undefined)
            return
          }
          if (!host && message.to === me.userId && message.kind === 'offer' && message.data) {
            const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
            peers.current.set(message.from, pc)
            pc.ontrack = (event) => { if (videoRef.current) { videoRef.current.srcObject = event.streams[0]; setConnected(true) } }
            pc.onicecandidate = (event) => { if (event.candidate) send({ kind: 'ice', from: me.userId, to: message.from, data: event.candidate.toJSON() }) }
            pc.onconnectionstatechange = () => setConnected(pc.connectionState === 'connected')
            await pc.setRemoteDescription(message.data as RTCSessionDescriptionInit)
            const answer = await pc.createAnswer()
            await pc.setLocalDescription(answer)
            send({ kind: 'answer', from: me.userId, to: message.from, data: answer })
            return
          }
          if (!host && message.to === me.userId && message.kind === 'ice' && message.data) {
            const pc = peers.current.get(message.from)
            if (pc) await pc.addIceCandidate(message.data as RTCIceCandidateInit).catch(() => undefined)
          }
        })
        channel.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            if (!host) send({ kind: 'join', from: participant.userId, to: 'host' })
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setError('The live connection could not be established. Refresh and try again.')
        })
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Camera or stream connection is unavailable.')
      }
    }
    void setup()
    return () => {
      disposed = true
      peers.current.forEach((peer) => peer.close())
      peers.current.clear()
      localStream.current?.getTracks().forEach((track) => track.stop())
      localStream.current = null
      setConnected(false)
      if (channel) void createClient().removeChannel(channel)
      channelRef.current = null
    }
  }, [sessionId, isLive, host, connectViewer, send])

  const toggleTrack = (kind: 'video' | 'audio') => {
    const track = localStream.current?.getTracks().find((item) => item.kind === kind)
    if (!track) return
    track.enabled = !track.enabled
    if (kind === 'video') setCameraOn(track.enabled)
    else setMicOn(track.enabled)
  }

  const startCamera = async () => {
    setStarting(true); setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true })
      localStream.current = stream
      if (videoRef.current) videoRef.current.srcObject = stream
      setCameraReady(true)
      setCameraOn(true); setMicOn(true)
      for (const viewerId of waitingViewers.current) await connectViewer(viewerId)
      waitingViewers.current.clear()
    } catch (cause) {
      setError(cause instanceof Error && cause.name === 'NotAllowedError' ? 'Allow camera and microphone access in your browser to go live.' : 'No camera or microphone was found. Connect a device and try again.')
    } finally { setStarting(false) }
  }

  return <div className="relative mx-auto aspect-[9/16] max-h-[78vh] min-h-[26rem] w-full max-w-[27rem] overflow-hidden rounded-[1.8rem] bg-[#10161c] text-white shadow-2xl shadow-slate-900/20 sm:aspect-[4/5]">
    <video ref={videoRef} autoPlay playsInline muted={host || muted} className={`size-full object-cover ${host && !cameraOn ? 'opacity-0' : ''}`} aria-label={host ? 'Your live camera preview' : 'Live class video'} />
    {host && !cameraReady && <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_50%_30%,#2c4350_0%,#111a20_55%,#0a1015_100%)] px-8 text-center"><div><span className="mx-auto grid size-16 place-items-center rounded-2xl bg-white/10"><Video className="size-7 text-cyan-200" /></span><h2 className="mt-5 text-xl font-semibold">Your camera is ready</h2><p className="mt-2 text-sm leading-6 text-white/65">Start your camera to preview the lesson. Your class can watch once you go live.</p><button onClick={() => void startCamera()} disabled={starting} className="mt-5 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-60">{starting ? 'Opening camera…' : 'Start camera'}</button></div></div>}
    {!host && !connected && <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_50%_30%,#2c4350_0%,#111a20_55%,#0a1015_100%)] px-8 text-center"><div><span className="mx-auto grid size-16 place-items-center rounded-2xl bg-white/10"><Radio className="size-7 animate-pulse text-cyan-200" /></span><p className="mt-5 text-sm font-semibold">{error ? 'Stream unavailable' : isLive ? 'Connecting to the classroom' : 'Class is not live yet'}</p><p className="mt-2 text-xs leading-5 text-white/55">{error || (isLive ? 'Your teacher’s video will appear here when the connection is ready.' : 'Come back when your teacher starts the broadcast.')}</p></div></div>}
    {error && (host || connected) && <div role="alert" className="absolute left-3 right-3 top-16 rounded-xl bg-rose-950/85 px-3 py-2 text-xs text-white">{error}</div>}
    <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/65" />
    <header className="absolute left-3 right-3 top-3 flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2 rounded-full bg-black/40 p-1.5 pr-3 backdrop-blur"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-cyan-200 text-xs font-black text-slate-950">EL</span><div className="min-w-0"><p className="truncate text-xs font-bold">{host ? 'Your classroom' : 'Live classroom'}</p><p className="truncate text-[10px] text-white/65">{title}</p></div></div>
      <div className="flex shrink-0 items-center gap-2"><span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[10px] font-bold ${isLive ? 'bg-rose-600' : 'bg-white/20'}`}>{isLive && <span className="size-1.5 animate-pulse rounded-full bg-white" />}{isLive ? 'LIVE' : 'UP NEXT'}</span>{isLive && <span className="flex items-center gap-1 rounded-full bg-black/40 px-2.5 py-1.5 text-[10px] font-semibold backdrop-blur"><Users className="size-3" />{host ? viewers : connected ? '1' : '—'}</span>}</div>
    </header>
    <div className="pointer-events-none absolute bottom-24 right-3 flex flex-col items-center gap-3">{reactions.map((reaction) => <span key={reaction.id} className="animate-bounce text-3xl drop-shadow-lg">{reaction.emoji}</span>)}</div>
    {!host && isLive && <div className="absolute bottom-4 left-3 right-3 flex items-center justify-between"><div className="flex items-center gap-2"><button onClick={() => setMuted((value) => !value)} aria-label={muted ? 'Turn sound on' : 'Mute stream'} className="grid size-10 place-items-center rounded-full bg-black/45 backdrop-blur">{muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}</button><span className="text-xs font-medium text-white/80">{connected ? 'You’re watching live' : 'Joining stream…'}</span></div><button onClick={() => send({ kind: 'reaction', from: identity.current?.userId || 'viewer', to: 'all', data: EMOJIS[Math.floor(Math.random() * EMOJIS.length)] })} aria-label="Send applause" className="grid size-11 place-items-center rounded-full bg-cyan-200 text-xl text-slate-950 shadow-lg">👏</button></div>}
    {host && cameraReady && <div className="absolute bottom-4 left-3 right-3 flex items-center justify-between"><span className="flex items-center gap-1.5 text-xs font-semibold text-white/80"><Signal className="size-4 text-emerald-300" />{cameraOn ? 'Camera is on' : 'Camera is off'}</span><div className="flex gap-2"><button onClick={() => toggleTrack('audio')} aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'} className="grid size-10 place-items-center rounded-full bg-black/45 backdrop-blur">{micOn ? <Mic className="size-4" /> : <MicOff className="size-4 text-rose-300" />}</button><button onClick={() => toggleTrack('video')} aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'} className="grid size-10 place-items-center rounded-full bg-black/45 backdrop-blur">{cameraOn ? <Camera className="size-4" /> : <CameraOff className="size-4 text-rose-300" />}</button></div></div>}
    {!host && connected && <button onClick={() => { const video = videoRef.current; if (video?.requestFullscreen) void video.requestFullscreen() }} className="absolute right-3 top-16 grid size-9 place-items-center rounded-full bg-black/35 text-white/80" aria-label="Enter full screen"><Maximize className="size-4" /></button>}
  </div>
}
