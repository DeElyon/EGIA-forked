import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { checkPermission } from '@/lib/abac'
import { getSchoolStudentControlsAction } from '@/app/actions/school-controls'
import { db } from '@/lib/db'
import { conversation, conversationParticipant, user } from '@/lib/db/schema'
import { rateLimit } from '@/lib/rate-limit'
import { getMessageMediaAdmin, inspectMessageMedia, MESSAGE_MEDIA_BUCKET, MESSAGE_MEDIA_MAX_BYTES, safeAttachmentName } from '@/lib/messaging/media-storage'
import { getSchoolLocalHour, isWithinMessagingHours } from '@/lib/messaging/controls'
import { hasSameOrigin } from '@/lib/wallet/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin uploads are not allowed.' }, { status: 403 })

  const session = await auth.getSession()
  const actor = session?.user
  if (!actor) return NextResponse.json({ error: 'Sign in before attaching media.' }, { status: 401 })

  const limit = rateLimit(`message-media:${actor.id}`, 12, 60 * 60)
  if (!limit.allowed) return NextResponse.json({ error: 'Attachment limit reached. Try again later.' }, { status: 429 })
  const contentLength = Number(request.headers.get('content-length') || 0)
  if (contentLength > MESSAGE_MEDIA_MAX_BYTES + 1024 * 1024) {
    return NextResponse.json({ error: 'Attachments must be 50 MB or smaller.' }, { status: 413 })
  }

  const form = await request.formData().catch(() => null)
  const conversationId = form?.get('conversationId')
  const file = form?.get('file')
  if (typeof conversationId !== 'string' || !conversationId || !file || typeof file === 'string' || !('arrayBuffer' in file)) {
    return NextResponse.json({ error: 'Choose an image or video to attach.' }, { status: 400 })
  }
  if (file.size <= 0 || file.size > MESSAGE_MEDIA_MAX_BYTES) {
    return NextResponse.json({ error: 'Attachments must be between 1 byte and 50 MB.' }, { status: 413 })
  }

  try {
    const currentUser = await db.query.user.findFirst({ where: eq(user.id, actor.id) })
    if (!currentUser) return NextResponse.json({ error: 'User account not found.' }, { status: 401 })
    if (['STUDENT', 'PUPIL'].includes(actor.role || '')) {
      const controls = await getSchoolStudentControlsAction(currentUser.schoolId || undefined)
      if (!controls.messagingAllowed || !isWithinMessagingHours(getSchoolLocalHour(), controls.messagingStartHour, controls.messagingEndHour)) {
        return NextResponse.json({ error: 'Student messaging is currently outside the school’s allowed hours.' }, { status: 403 })
      }
    }
    const membership = await db.query.conversationParticipant.findFirst({
      where: and(
        eq(conversationParticipant.conversationId, conversationId),
        eq(conversationParticipant.userId, actor.id),
      ),
    })
    if (!membership) return NextResponse.json({ error: 'You are not a participant in this conversation.' }, { status: 403 })

    const permitted = await checkPermission(actor.id, actor.role || '', 'create', 'message', { conversationId })
    if (!permitted) return NextResponse.json({ error: 'You cannot attach media to this conversation.' }, { status: 403 })

    const [activeConversation] = await db.select().from(conversation).where(eq(conversation.id, conversationId)).limit(1)
    if (!activeConversation || (actor.role !== 'SUPER_ADMIN' && currentUser.schoolId && activeConversation.schoolId !== currentUser.schoolId)) {
      return NextResponse.json({ error: 'Conversation not found in your school.' }, { status: 404 })
    }

    const bytes = new Uint8Array(await file.arrayBuffer())
    const inspected = inspectMessageMedia(bytes)
    if (!inspected) return NextResponse.json({ error: 'This file type is not supported. Use JPEG, PNG, WebP, MP4, or WebM.' }, { status: 415 })
    const path = `${activeConversation.schoolId || 'platform'}/${conversationId}/${actor.id}/${randomUUID()}.${inspected.extension}`
    const storage = getMessageMediaAdmin()
    const { error } = await storage.storage.from(MESSAGE_MEDIA_BUCKET).upload(path, bytes, {
      contentType: inspected.contentType,
      cacheControl: '3600',
      upsert: false,
    })
    if (error) throw new Error('The media file could not be stored securely.')

    return NextResponse.json({
      attachment: {
        path,
        name: safeAttachmentName(file.name),
        contentType: inspected.contentType,
        size: file.size,
      },
      reviewStatus: 'PENDING_REVIEW',
    }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('Private message media upload failed.', error)
    return NextResponse.json({ error: 'Media upload is temporarily unavailable.' }, { status: 500 })
  }
}
