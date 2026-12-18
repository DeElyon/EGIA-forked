'use client'

import React, { useState, useEffect, useRef } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Send, Search, MoreVertical,
  Image as ImageIcon,
  User, CheckCheck, Phone, Video, Plus,
  Hash, Trash, Users, X
} from 'lucide-react'
import {
  getConversations, getMessages, sendMessage, createConversation,
  createGroupConversation, getAllUsersForMessaging,
  adminDeleteMessage, adminDeleteConversation
} from '@/app/actions/messaging'
import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription'
import { toast } from 'sonner'
import { createClient } from '@/utils/supabase/client'
import { getSchoolStudentControlsAction } from '@/app/actions/school-controls'
import { moderateMessage } from '@/lib/moderation'
import { getSchoolLocalHour, isWithinMessagingHours } from '@/lib/messaging/controls'

interface UnifiedChatProps {
  role: 'admin' | 'teacher' | 'parent' | 'student'
}

function renderSafeMessageContent(content: string) {
  const parts = content.split(/((?:https?:\/\/|www\.)[^\s<>]+)/gi)
  return parts.map((part, index) => {
    if (!/^(?:https?:\/\/|www\.)/i.test(part)) return part
    if (!moderateMessage(part).allowed) return <span key={index}>{part}</span>
    try {
      const url = new URL(part.startsWith('www.') ? `https://${part}` : part)
      if (!['http:', 'https:'].includes(url.protocol)) return <span key={index}>{part}</span>
      return <a key={index} href={url.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 break-all">{part}</a>
    } catch {
      return <span key={index}>{part}</span>
    }
  })
}

export default function UnifiedChat({ role }: UnifiedChatProps) {
  const [mounted, setMounted] = useState(false)
  const [conversations, setConversations] = useState<any[]>([])

  // Student messaging time controls
  const [messagingLocked, setMessagingLocked] = useState(false)
  const [messagingLockReason, setMessagingLockReason] = useState('')

  const checkMessagingControls = () => {
    if (role !== 'student') return
    getSchoolStudentControlsAction()
      .then(controls => {
        const currentHour = getSchoolLocalHour()
        if (!controls.messagingAllowed) {
          setMessagingLocked(true)
          setMessagingLockReason('Messaging is currently disabled by your school administration.')
        } else if (!isWithinMessagingHours(currentHour, controls.messagingStartHour, controls.messagingEndHour)) {
          setMessagingLocked(true)
          setMessagingLockReason(`Messaging is allowed between ${controls.messagingStartHour}:00 and ${controls.messagingEndHour}:00. Current time is outside permitted hours.`)
        } else {
          setMessagingLocked(false)
          setMessagingLockReason('')
        }
      })
      .catch(err => console.warn('Messaging controls check error:', err))
  }

  useEffect(() => {
    checkMessagingControls()
  }, [role])

  useRealtimeSubscription('system_settings', () => {
    checkMessagingControls()
  })
  const [selectedChat, setSelectedChat] = useState<any>(null)
  const [messages, setMessages] = useState<any[]>([])
  const [newMessage, setNewMessage] = useState('')
  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [loading, setLoading] = useState(true)
  const [currentUserId, setCurrentUserId] = useState<string>('')

  useEffect(() => {
    setMounted(true)
  }, [])

  // Modals / New Conversation flow state
  const [isNewChatModalOpen, setIsNewChatModalOpen] = useState(false)
  const [allUsers, setAllUsers] = useState<any[]>([])
  const [selectedParticipants, setSelectedParticipants] = useState<string[]>([])
  const [groupName, setGroupName] = useState('')
  const [chatType, setChatType] = useState<'INDIVIDUAL' | 'GROUP'>('INDIVIDUAL')

  // Search filter
  const [searchQuery, setSearchQuery] = useState('')

  const theme = {
    admin: { primary: 'bg-amber-600', hover: 'hover:bg-amber-700', text: 'text-amber-600', border: 'border-amber-100', bg: 'bg-amber-50', shadow: 'shadow-amber-100', darkText: 'text-amber-900' },
    teacher: { primary: 'bg-purple-600', hover: 'hover:bg-purple-700', text: 'text-purple-600', border: 'border-purple-100', bg: 'bg-purple-50', shadow: 'shadow-purple-100', darkText: 'text-purple-900' },
    parent: { primary: 'bg-emerald-600', hover: 'hover:bg-emerald-700', text: 'text-emerald-600', border: 'border-emerald-100', bg: 'bg-emerald-50', shadow: 'shadow-emerald-100', darkText: 'text-emerald-900' },
    student: { primary: 'bg-orange-600', hover: 'hover:bg-orange-700', text: 'text-orange-600', border: 'border-orange-100', bg: 'bg-orange-50', shadow: 'shadow-orange-100', darkText: 'text-orange-900' },
  }[role]

  useEffect(() => {
    // Get the current authenticated user's ID
    const supabase = createClient()
    supabase.auth.getUser().then(({ data }) => {
      if (data?.user) {
        setCurrentUserId(data.user.id)
      }
    })
    fetchConversations()
    loadUsers()
  }, [])

  useEffect(() => {
    if (selectedChat) {
      fetchMessages(selectedChat.id)
    }
  }, [selectedChat])

  const selectedChatRef = useRef(selectedChat)
  useEffect(() => {
    selectedChatRef.current = selectedChat
  }, [selectedChat])

  // Real-time table subscriptions with stable refs to prevent re-subscribe loops
  const handleMessageRealtime = React.useCallback(() => {
    if (selectedChatRef.current) {
      fetchMessages(selectedChatRef.current.id)
    }
    fetchConversations()
  }, [])

  const handleConversationRealtime = React.useCallback(() => {
    fetchConversations()
  }, [])

  useRealtimeSubscription('message', handleMessageRealtime)
  useRealtimeSubscription('message_media_review', handleMessageRealtime)
  useRealtimeSubscription('conversation', handleConversationRealtime)
  useRealtimeSubscription('conversation_participant', handleConversationRealtime)

  const fetchConversations = async () => {
    try {
      const convs = await getConversations()
      setConversations(convs)
      if (convs.length > 0 && !selectedChat) {
        setSelectedChat(convs[0])
      }
    } catch (error) {
      console.error('Failed to fetch conversations:', error)
    } finally {
      setLoading(false)
    }
  }

  const fetchMessages = async (convId: string) => {
    try {
      const msgs = await getMessages(convId)
      setMessages(msgs)
    } catch (error) {
      console.error('Failed to fetch messages:', error)
    }
  }

  const loadUsers = async () => {
    try {
      const users = await getAllUsersForMessaging()
      if (users) {
        setAllUsers(users)
      }
    } catch (error) {
      console.error('Failed to load system users:', error)
    }
  }

  const handleSendMessage = async () => {
    if (messagingLocked) {
      toast.error(messagingLockReason || 'Messaging is currently restricted by school controls.')
      return
    }

    if ((!newMessage.trim() && selectedFiles.length === 0) || !selectedChat || uploading) return

    const text = newMessage
    setUploading(true)

    try {
      const attachments: Array<{ path: string; name: string; contentType: string; size: number }> = []
      for (const file of selectedFiles) {
        const form = new FormData()
        form.set('conversationId', selectedChat.id)
        form.set('file', file)
        const upload = await fetch('/api/messages/attachments', { method: 'POST', body: form })
        const result = await upload.json()
        if (!upload.ok || !result.attachment) throw new Error(result.error || 'The attachment could not be uploaded.')
        attachments.push(result.attachment)
      }
      await sendMessage(selectedChat.id, text, attachments)
      setNewMessage('')
      setSelectedFiles([])
      fetchMessages(selectedChat.id)
      if (attachments.length) toast.info('Your media was sent for school review. It will appear to participants after approval.')
    } catch (error: any) {
      console.error('Failed to send message:', error)
      toast.error(error?.message || 'Failed to send message')
    } finally {
      setUploading(false)
    }
  }

  const handleCreateChat = async () => {
    if (chatType === 'INDIVIDUAL') {
      if (selectedParticipants.length === 0) {
        toast.error('Please select a recipient')
        return
      }
      try {
        const conv = await createConversation(selectedParticipants[0])
        setSelectedChat(conv)
        setIsNewChatModalOpen(false)
        fetchConversations()
        toast.success('Direct chat started!')
      } catch (err: any) {
        toast.error(err?.message || 'Failed to start chat')
      }
    } else {
      if (selectedParticipants.length === 0) {
        toast.error('Select at least one group member')
        return
      }
      if (!groupName.trim()) {
        toast.error('Group name is required')
        return
      }
      try {
        const conv = await createGroupConversation(selectedParticipants, groupName)
        setSelectedChat(conv)
        setIsNewChatModalOpen(false)
        fetchConversations()
        toast.success('Group chat created!')
      } catch (err: any) {
        toast.error(err?.message || 'Failed to create group')
      }
    }
  }

  const handleDeleteConversation = async (convId: string) => {
    if (confirm('Are you sure you want to delete this entire conversation?')) {
      try {
        await adminDeleteConversation(convId)
        setSelectedChat(null)
        fetchConversations()
        toast.success('Conversation deleted')
      } catch (err: any) {
        toast.error(err?.message || 'Failed to delete conversation')
      }
    }
  }

  const handleDeleteMessage = async (msgId: string) => {
    if (confirm('Delete this message?')) {
      try {
        await adminDeleteMessage(msgId)
        if (selectedChat) fetchMessages(selectedChat.id)
        toast.success('Message deleted')
      } catch (err: any) {
        toast.error(err?.message || 'Failed to delete message')
      }
    }
  }

  const toggleParticipant = (userId: string) => {
    setSelectedParticipants(prev =>
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
    )
  }

  const filteredConversations = conversations.filter(conv => {
    const nameToSearch = conv.name || conv.participants?.find((p: any) => p.userId !== currentUserId)?.user?.name || ''
    return nameToSearch.toLowerCase().includes(searchQuery.toLowerCase())
  })

  if (!mounted || loading) return <div className="p-8 text-center font-bold text-slate-400">Loading messaging portal...</div>

  return (
    <div className="h-[calc(100vh-140px)] flex bg-white/50 backdrop-blur-xl rounded-[3rem] overflow-hidden border border-slate-200/50 shadow-2xl shadow-slate-200/50 relative">
      {/* Sidebar */}
      <div className="w-80 md:w-96 border-r border-slate-100 flex flex-col bg-white">
        <div className="p-8 pb-4">
          <div className="flex items-center justify-between mb-8">
            <h2 className="text-3xl font-black text-slate-900 tracking-tighter">Messages.</h2>
            <Button
              onClick={() => {
                setSelectedParticipants([])
                setGroupName('')
                setIsNewChatModalOpen(true)
              }}
              size="icon"
              className={`${theme.primary} ${theme.hover} rounded-xl w-10 h-10`}
            >
              <Plus className="w-5 h-5 text-white" />
            </Button>
          </div>
          <div className="relative mb-6">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
            <Input
              placeholder="Search conversations..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-12 h-14 bg-slate-50 border-none rounded-2xl text-sm font-bold focus:bg-white transition-all"
            />
          </div>
        </div>

        <div className="flex-grow overflow-y-auto px-4 space-y-2">
          {filteredConversations.length === 0 ? (
            <p className="p-8 text-center text-xs font-bold text-slate-400">No conversations found</p>
          ) : (
            filteredConversations.map((conv) => {
              const otherParticipant = conv.participants?.find((p: any) => p.userId !== currentUserId)?.user
              const chatName = conv.type === 'GROUP' ? conv.name : (otherParticipant?.name || otherParticipant?.email || 'Direct Chat')
              return (
                <div key={conv.id} className="relative group">
                  <button
                    onClick={() => setSelectedChat(conv)}
                    className={`w-full p-5 rounded-[2rem] flex items-center gap-4 transition-all ${
                      selectedChat?.id === conv.id ? theme.bg : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div className={`w-14 h-14 rounded-2xl flex items-center justify-center font-black text-white ${
                        conv.type === 'GROUP' ? 'bg-slate-900' : theme.primary
                      }`}>
                        {conv.type === 'GROUP' ? <Hash className="w-6 h-6" /> : <User className="w-6 h-6" />}
                      </div>
                    </div>
                    <div className="flex-grow text-left">
                      <div className="flex justify-between items-center mb-1">
                        <span className={`font-black text-sm truncate max-w-[120px] ${selectedChat?.id === conv.id ? theme.darkText : 'text-slate-900'}`}>
                          {chatName}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400">
                          {conv.updatedAt ? new Date(conv.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-medium truncate max-w-[150px]">
                        {conv.messages?.[0]?.content || 'Start a conversation'}
                      </p>
                    </div>
                  </button>

                  {role === 'admin' && (
                    <button
                      onClick={() => handleDeleteConversation(conv.id)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 p-2 bg-red-100 hover:bg-red-200 text-red-600 rounded-lg transition-all"
                    >
                      <Trash className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* Chat Area */}
      <div className="flex-grow flex flex-col bg-slate-50/50">
        {selectedChat ? (
          <>
            {/* Chat Header */}
            <div className="p-6 md:px-10 flex items-center justify-between border-b border-slate-100 bg-white">
               <div className="flex items-center gap-4">
                  <div className={`w-12 h-12 rounded-2xl ${selectedChat.type === 'GROUP' ? 'bg-slate-900' : theme.primary} flex items-center justify-center text-white shadow-lg`}>
                    {selectedChat.type === 'GROUP' ? <Hash className="w-6 h-6" /> : <User className="w-6 h-6" />}
                  </div>
                  <div>
                     <h3 className="font-black text-slate-900">
                       {selectedChat.type === 'GROUP' ? selectedChat.name : (selectedChat.participants?.find((p: any) => p.userId !== currentUserId)?.user?.name || selectedChat.participants?.find((p: any) => p.userId !== currentUserId)?.user?.email || 'Direct Chat')}
                     </h3>
                     <p className="text-xs font-bold text-emerald-500 flex items-center gap-1">
                       <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full" /> Realtime Database Sync
                     </p>
                  </div>
               </div>
               <div className="flex items-center gap-2">
                  <Button variant="ghost" size="icon" className={`text-slate-400 rounded-xl hover:${theme.text}`}><Phone size={20} /></Button>
                  <Button variant="ghost" size="icon" className={`text-slate-400 rounded-xl hover:${theme.text}`}><Video size={20} /></Button>
                  <div className="w-px h-6 bg-slate-200 mx-2" />
                  <Button variant="ghost" size="icon" className="text-slate-400 rounded-xl"><MoreVertical size={20} /></Button>
               </div>
            </div>

            {/* Messages List */}
            <div className="flex-grow overflow-y-auto p-8 md:p-12 space-y-8">
              {messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-slate-400 space-y-4">
                  <div className={`w-20 h-20 rounded-[2rem] bg-white shadow-xl flex items-center justify-center ${theme.text}`}>
                    <Send className="w-10 h-10" />
                  </div>
                  <p className="font-black text-sm uppercase tracking-widest">No messages yet</p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isMe = msg.senderId === currentUserId
                  return (
                    <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'} group relative`}>
                      <div className={`max-w-md space-y-2 ${isMe ? 'text-right' : 'text-left'}`}>
                         {!isMe && <p className="text-[10px] font-black text-slate-400 uppercase ml-4">{msg.sender?.name || msg.sender?.email || 'User'}</p>}
                         <div className={`p-4 sm:p-6 rounded-[2rem] sm:rounded-[2.5rem] shadow-xl shadow-slate-900/5 ${
                           isMe
                             ? `${theme.primary} text-white rounded-tr-none`
                             : 'bg-white text-slate-800 rounded-tl-none'
                         }`}>
                            {msg.content && <p className="text-sm font-bold leading-relaxed break-words text-left" dir="ltr">{renderSafeMessageContent(msg.content)}</p>}
                            {Array.isArray(msg.attachments) && msg.attachments.map((attachment: any) => (
                              <div key={attachment.path} className="mt-2 text-left">
                                {attachment.status === 'APPROVED' && attachment.url ? (
                                  attachment.contentType.startsWith('image/') ? (
                                    <a href={attachment.url} target="_blank" rel="noopener noreferrer" aria-label={`Open approved image ${attachment.name}`}>
                                      {/* The upload API validates image signatures and serves only approved private media. */}
                                      <img src={attachment.url} alt={attachment.name} loading="lazy" className="max-h-72 max-w-full rounded-xl object-contain" />
                                    </a>
                                  ) : (
                                    <video src={attachment.url} controls preload="metadata" className="max-h-72 max-w-full rounded-xl" aria-label={attachment.name} />
                                  )
                                ) : (
                                  <p className="rounded-lg bg-slate-900/10 px-3 py-2 text-xs font-semibold">
                                    {attachment.status === 'PENDING_REVIEW' ? `Media awaiting school review: ${attachment.name}` : 'This attachment is unavailable.'}
                                  </p>
                                )}
                              </div>
                            ))}
                         </div>
                         <div className={`flex items-center gap-2 ${isMe ? 'justify-end' : 'justify-start'} px-4`}>
                            {msg.createdAt ? (() => {
                              const sentAt = new Date(msg.createdAt)
                              if (Number.isNaN(sentAt.getTime())) return null
                              return (
                                <time
                                  dateTime={sentAt.toISOString()}
                                  title={sentAt.toLocaleString()}
                                  className="text-[10px] font-bold text-slate-400"
                                >
                                  {sentAt.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                                </time>
                              )
                            })() : null}
                            {isMe && <CheckCheck className="w-3 h-3 text-emerald-500" />}

                            {role === 'admin' && (
                              <button
                                onClick={() => handleDeleteMessage(msg.id)}
                                className="opacity-0 group-hover:opacity-100 ml-2 p-1 bg-red-100 hover:bg-red-200 text-red-600 rounded"
                              >
                                <Trash className="w-3 h-3" />
                              </button>
                            )}
                         </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {/* Message Input */}
            <div className="p-3 sm:p-6 md:px-12 bg-white">
              {selectedFiles.length > 0 && <div className="mb-2 flex flex-wrap gap-2">{selectedFiles.map((file, index) => <span key={`${file.name}-${index}`} className="flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">{file.name}<button type="button" aria-label={`Remove ${file.name}`} onClick={() => setSelectedFiles((files) => files.filter((_, fileIndex) => fileIndex !== index))}><X size={14} /></button></span>)}</div>}
              <div className={`flex items-center gap-2 sm:gap-4 bg-slate-50 p-2 sm:p-3 rounded-[2.5rem] border-2 border-transparent focus-within:${theme.border} focus-within:bg-white transition-all shadow-inner w-full`}>
                 <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple className="sr-only" onChange={(event) => {
                   const incoming = Array.from(event.currentTarget.files || [])
                   const valid = incoming.filter((file) => file.size > 0 && file.size <= 50 * 1024 * 1024 && /^(image\/(jpeg|png|webp)|video\/(mp4|webm))$/.test(file.type))
                   if (valid.length !== incoming.length) toast.error('Use JPEG, PNG, WebP, MP4, or WebM files up to 50 MB each.')
                   setSelectedFiles((files) => {
                     const combined = [...files, ...valid]
                     if (combined.length > 5) toast.error('A message can include at most five files.')
                     return combined.slice(0, 5)
                   })
                   event.currentTarget.value = ''
                 }} />
                 <Button type="button" variant="ghost" size="icon" onClick={() => fileInputRef.current?.click()} aria-label="Attach images or videos" className="text-slate-400 rounded-full hover:bg-white shrink-0"><ImageIcon size={20} /></Button>
                 <Input
                   placeholder="Type a message..."
                   dir="ltr"
                   className="flex-1 min-w-0 bg-transparent border-none focus-visible:ring-0 text-sm font-bold h-10 shadow-none text-left"
                   value={newMessage}
                   onChange={(e) => setNewMessage(e.target.value)}
                   onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSendMessage()}
                 />
                 <Button
                   type="button"
                   disabled={uploading || (!newMessage.trim() && selectedFiles.length === 0)}
                   className={`${theme.primary} ${theme.hover} w-10 h-10 sm:w-12 sm:h-12 rounded-full shadow-lg shrink-0`}
                   onClick={handleSendMessage}
                 >
                    {uploading ? <span className="text-xs text-white">…</span> : <Send className="w-4 h-4 sm:w-5 sm:h-5 text-white" />}
                 </Button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex-grow flex flex-col items-center justify-center text-slate-400 space-y-6">
            <div className={`w-32 h-32 rounded-[3rem] bg-white shadow-2xl flex items-center justify-center ${theme.text}`}>
              <Send className="w-16 h-16" />
            </div>
            <div className="text-center">
              <h3 className="text-2xl font-black text-slate-900 tracking-tight mb-2">Select a Conversation</h3>
              <p className="font-bold text-xs uppercase tracking-widest">Connect with your community instantly.</p>
            </div>
          </div>
        )}
      </div>

      {/* NEW CHAT MODAL */}
      {isNewChatModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <Card className="w-full max-w-lg rounded-[2rem] shadow-2xl border-none overflow-hidden bg-white">
            <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <h3 className="font-black text-xl text-slate-950">Start a Conversation</h3>
              <Button variant="ghost" size="icon" className="rounded-full" onClick={() => setIsNewChatModalOpen(false)}>
                <X className="w-5 h-5" />
              </Button>
            </div>
            <CardContent className="p-6 space-y-6">
              <div className="flex gap-4">
                <Button
                  onClick={() => setChatType('INDIVIDUAL')}
                  className={`flex-1 h-12 rounded-xl font-bold border-2 ${
                    chatType === 'INDIVIDUAL' ? 'border-purple-600 bg-purple-50 text-purple-700' : 'border-slate-100 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                  variant="ghost"
                >
                  <User className="w-4 h-4 mr-2" /> Direct Message
                </Button>
                <Button
                  onClick={() => setChatType('GROUP')}
                  className={`flex-1 h-12 rounded-xl font-bold border-2 ${
                    chatType === 'GROUP' ? 'border-purple-600 bg-purple-50 text-purple-700' : 'border-slate-100 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                  variant="ghost"
                >
                  <Users className="w-4 h-4 mr-2" /> Group Chat
                </Button>
              </div>

              {chatType === 'GROUP' && (
                <div className="space-y-2">
                  <label className="text-xs font-black text-slate-500 uppercase">Group Chat Name</label>
                  <Input
                    placeholder="Enter group name..."
                    value={groupName}
                    onChange={e => setGroupName(e.target.value)}
                    className="h-12 rounded-xl border-slate-200 font-semibold"
                  />
                </div>
              )}

              <div className="space-y-2">
                <label className="text-xs font-black text-slate-500 uppercase">Select Participants</label>
                <div className="max-h-60 overflow-y-auto space-y-2 border border-slate-100 rounded-xl p-3 bg-slate-50/50">
                  {allUsers.filter(u => u.id !== currentUserId).map(u => {
                    const isSelected = selectedParticipants.includes(u.id)
                    return (
                      <div
                        key={u.id}
                        onClick={() => toggleParticipant(u.id)}
                        className={`p-3 rounded-xl flex items-center justify-between cursor-pointer border-2 transition-all ${
                          isSelected ? 'border-purple-500 bg-purple-50' : 'border-transparent bg-white hover:bg-slate-50/50'
                        }`}
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-bold text-sm text-slate-900">{u.name || 'Anonymous'}</p>
                            <Badge className="text-[9px] px-2 py-0.5 uppercase tracking-wider font-bold border-none bg-slate-100 text-slate-700">
                              {u.role || 'USER'}
                            </Badge>
                          </div>
                          <p className="text-xs text-slate-400 font-medium">{u.email}</p>
                        </div>
                        <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${isSelected ? 'border-purple-600 bg-purple-600 text-white' : 'border-slate-300'}`}>
                          {isSelected && <CheckCheck className="w-3 h-3" />}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="pt-2 flex gap-4">
                <Button variant="outline" className="flex-1 h-12 rounded-xl font-bold" onClick={() => setIsNewChatModalOpen(false)}>
                  Cancel
                </Button>
                <Button className="flex-1 h-12 rounded-xl font-bold bg-slate-900 hover:bg-slate-800 text-white" onClick={handleCreateChat}>
                  Create Chat
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
