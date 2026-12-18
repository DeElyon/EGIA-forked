'use server'

import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { conversation, conversationParticipant, message, messageMediaReview, user, userRole, student, notification as notificationTable } from '@/lib/db/schema'
import { eq, and, inArray, sql, desc } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { checkPermission } from '@/lib/abac'
import { moderateMessage } from '@/lib/moderation'
import { canSchoolAdminAccess } from '@/lib/auth/school-admin-permissions'
import { getMessageMediaAdmin, MESSAGE_MEDIA_BUCKET } from '@/lib/messaging/media-storage'
import { getSchoolStudentControlsAction } from '@/app/actions/school-controls'
import { getSchoolLocalHour, isWithinMessagingHours } from '@/lib/messaging/controls'

type MessageAttachmentInput = { path: string; name: string; contentType: string; size: number }

function assertMessageAllowed(content: string) {
  if (content.length > 5000) throw new Error('Message content exceeds 5000 character limit.')
  const result = moderateMessage(content)
  if (!result.allowed) throw new Error(result.reason)
}

async function getUserId() {
  const session = await auth.getSession()
  if (!session?.user) throw new Error('Unauthorized')
  return session.user.id
}

async function getUserWithSchool(userId: string) {
  const currentUser = await db.query.user.findFirst({
    where: eq(user.id, userId),
    with: {
      userRole: true
    }
  })
  if (!currentUser) throw new Error('User account not found')
  return currentUser
}

async function verifyParticipant(conversationId: string, userId: string) {
  const participant = await db.query.conversationParticipant.findFirst({
    where: and(
      eq(conversationParticipant.conversationId, conversationId),
      eq(conversationParticipant.userId, userId)
    )
  })
  if (!participant) {
    throw new Error('Forbidden: You are not a participant in this conversation')
  }
}

export async function getConversations() {
  const userId = await getUserId()
  const currentUser = await getUserWithSchool(userId)

  const hasPermission = await checkPermission(
    userId,
    currentUser.userRole?.role || '',
    'read',
    'message'
  )

  if (!hasPermission) throw new Error('Permission denied')

  const participants = await db.query.conversationParticipant.findMany({
    where: eq(conversationParticipant.userId, userId),
    with: {
      conversation: {
        with: {
          messages: {
            limit: 1,
            orderBy: (message, { desc }) => [desc(message.createdAt)],
          },
          participants: {
            with: {
              user: true,
            },
          },
        },
      },
    },
  })

  return participants
    .map(p => p.conversation)
    .filter(c => currentUser.userRole?.role === 'SUPER_ADMIN' || !c.schoolId || !currentUser.schoolId || c.schoolId === currentUser.schoolId)
}

export async function createConversation(recipientId: string, type: 'INDIVIDUAL' | 'GROUP' = 'INDIVIDUAL', name?: string) {
  const userId = await getUserId()
  const currentUser = await getUserWithSchool(userId)

  const hasPermission = await checkPermission(
    userId,
    currentUser.userRole?.role || '',
    'create',
    'message',
    { recipientId, type }
  )

  if (!hasPermission) throw new Error('Permission denied')

  const recipient = await db.query.user.findFirst({
    where: eq(user.id, recipientId),
  })

  if (!recipient) throw new Error('Recipient not found')

  if (currentUser.userRole?.role !== 'SUPER_ADMIN' && currentUser.schoolId && recipient.schoolId && currentUser.schoolId !== recipient.schoolId) {
    throw new Error('Messaging is restricted to members registered within your specific school.')
  }

  return await db.transaction(async (tx) => {
    const convId = crypto.randomUUID()
    const newConversation = (await tx.insert(conversation).values({
      id: convId,
      schoolId: currentUser.schoolId || recipient.schoolId || null,
      type,
      name,
    }).returning())[0]

    await tx.insert(conversationParticipant).values([
      { id: crypto.randomUUID(), conversationId: convId, userId },
      { id: crypto.randomUUID(), conversationId: convId, userId: recipientId },
    ])

    return newConversation
  })
}

export async function createGroupConversation(participantIds: string[], groupName: string) {
  const userId = await getUserId()
  const currentUser = await getUserWithSchool(userId)

  if (!groupName || !groupName.trim()) throw new Error('Group name is required')

  const allParticipantIds = Array.from(new Set([userId, ...participantIds]))

  // Verify all participants exist and belong to the same school
  const users = await db.query.user.findMany({
    where: inArray(user.id, allParticipantIds)
  })

  if (users.length !== allParticipantIds.length) {
    throw new Error('One or more group participants could not be found')
  }

  if (currentUser.userRole?.role !== 'SUPER_ADMIN' && currentUser.schoolId) {
    const mismatched = users.some(u => u.schoolId && u.schoolId !== currentUser.schoolId)
    if (mismatched) {
      throw new Error('All group participants must belong to your school.')
    }
  }

  return await db.transaction(async (tx) => {
    const convId = crypto.randomUUID()
    const newConversation = (await tx.insert(conversation).values({
      id: convId,
      schoolId: currentUser.schoolId || null,
      type: 'GROUP',
      name: groupName.trim(),
    }).returning())[0]

    const participantInserts = allParticipantIds.map(pId => ({
      id: crypto.randomUUID(),
      conversationId: convId,
      userId: pId
    }))

    await tx.insert(conversationParticipant).values(participantInserts)
    return newConversation
  })
}

export async function sendMessage(conversationId: string, content: string, attachments?: MessageAttachmentInput[]) {
  const userId = await getUserId()
  const currentUser = await getUserWithSchool(userId)

  if (['STUDENT', 'PUPIL'].includes(currentUser.userRole?.role || '')) {
    const controls = await getSchoolStudentControlsAction(currentUser.schoolId || undefined)
    if (!controls.messagingAllowed) throw new Error('Messaging is currently disabled by your school administration.')
    if (!isWithinMessagingHours(getSchoolLocalHour(), controls.messagingStartHour, controls.messagingEndHour)) {
      throw new Error(`Messaging is allowed between ${controls.messagingStartHour}:00 and ${controls.messagingEndHour}:00 Africa/Lagos time.`)
    }
  }

  await verifyParticipant(conversationId, userId)

  const hasPermission = await checkPermission(
    userId,
    currentUser.userRole?.role || '',
    'create',
    'message',
    { conversationId }
  )

  if (!hasPermission) throw new Error('Permission denied')

  const cleanContent = content.trim()
  if (!cleanContent && !attachments?.length) throw new Error('Write a message or attach a file.')

  if (cleanContent.length > 5000) {
    throw new Error('Message content exceeds 5000 character limit')
  }

  if (attachments && (attachments.length > 5 || attachments.some((item) =>
    !item || typeof item.path !== 'string' || typeof item.name !== 'string' ||
    !['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'].includes(item.contentType) ||
    !Number.isInteger(item.size) || item.size <= 0 || item.size > 50 * 1024 * 1024
  ))) throw new Error('One message can include up to five supported images or videos.')

  const activeConversation = await db.query.conversation.findFirst({ where: eq(conversation.id, conversationId) })
  if (!activeConversation) throw new Error('Conversation not found.')
  const pathPrefix = `${activeConversation.schoolId || 'platform'}/${conversationId}/${userId}/`
  if (attachments?.some(({ path }) => !path.startsWith(pathPrefix) || path.includes('..'))) {
    throw new Error('One or more attachments are invalid for this conversation.')
  }

  const moderation = moderateMessage(cleanContent)
  if (!moderation.allowed) {
    try {
      const studentRecord = await db.query.student.findFirst({
        where: eq(student.userId, userId)
      })
      if (studentRecord) {
        const recordId = crypto.randomUUID()
        await db.execute(sql`
          INSERT INTO public.disciplinary_records (
            id, student_id, reported_by_id, incident_date, incident_type, description, status, created_at, updated_at
          ) VALUES (
            ${recordId}::uuid,
            ${studentRecord.id}::uuid,
            ${userId}::uuid,
            CURRENT_DATE,
            'In-App Messaging Violation',
            ${`An attempted message was blocked by the ${moderation.category} safety rule. ${moderation.reason}`},
            'PENDING',
            NOW(),
            NOW()
          )
        `)
      }
    } catch (discErr) {
      console.warn('Could not auto-record messaging infraction:', discErr)
    }

    throw new Error(moderation.reason)
  }

  const messageId = crypto.randomUUID()
  const newMessage = await db.transaction(async (tx) => {
    const [created] = await tx.insert(message).values({
      id: messageId,
      conversationId,
      senderId: userId,
      schoolId: activeConversation.schoolId || currentUser.schoolId || null,
      content: cleanContent,
      attachments: attachments?.length ? attachments : null,
    }).returning()
    if (attachments?.length) {
      await tx.insert(messageMediaReview).values(attachments.map((item) => ({
        id: crypto.randomUUID(),
        messageId,
        conversationId,
        schoolId: activeConversation.schoolId || currentUser.schoolId || null,
        uploaderId: userId,
        storagePath: item.path,
        fileName: item.name,
        contentType: item.contentType,
        fileSize: item.size,
        status: 'PENDING_REVIEW',
      })))
    }
    return created
  })

  await db.update(conversation)
    .set({ updatedAt: new Date() })
    .where(eq(conversation.id, conversationId))

  const participants = await db.query.conversationParticipant.findMany({
    where: eq(conversationParticipant.conversationId, conversationId),
    columns: { userId: true },
  })
  const recipientIds = participants.map(({ userId }) => userId).filter(id => id !== userId)
  if (recipientIds.length) {
    const { sendPushNotification } = await import('@/lib/services/notifications')
    const preview = cleanContent.slice(0, 180) || (attachments?.length ? 'Sent media for review' : 'New message')
    await Promise.all(recipientIds.map(recipientId => sendPushNotification({
      userId: recipientId,
      title: 'New message',
      body: preview,
      type: 'MESSAGE',
      data: { conversationId, messageId: newMessage.id, senderId: userId },
      link: '/dashboard/communication',
      eventKey: `message:${newMessage.id}:${recipientId}`,
    }).catch(error => console.error('Message notification failed', { conversationId, recipientId, error }))))
  }

  revalidatePath('/dashboard/communication')
  return newMessage
}

export async function getMessages(conversationId: string) {
  const userId = await getUserId()
  const currentUser = await getUserWithSchool(userId)

  await verifyParticipant(conversationId, userId)

  const hasPermission = await checkPermission(
    userId,
    currentUser.userRole?.role || '',
    'read',
    'message',
    { conversationId }
  )

  if (!hasPermission) throw new Error('Permission denied')

  const records = await db.query.message.findMany({
    where: eq(message.conversationId, conversationId),
    orderBy: (message, { asc }) => [asc(message.createdAt)],
    with: {
      sender: true
    }
  })
  const messageIds = records.map((record) => record.id)
  if (!messageIds.length) return records
  const reviews = await db.select().from(messageMediaReview).where(inArray(messageMediaReview.messageId, messageIds))
  const reviewByPath = new Map(reviews.map((review) => [review.storagePath, review]))
  const storage = getMessageMediaAdmin().storage.from(MESSAGE_MEDIA_BUCKET)
  return Promise.all(records.map(async (record) => {
    const items = Array.isArray(record.attachments) ? record.attachments as MessageAttachmentInput[] : []
    const safeAttachments = await Promise.all(items.map(async (attachment) => {
      const review = reviewByPath.get(attachment.path)
      if (!review || review.status === 'EXPIRED' || review.status === 'REJECTED') {
        return { ...attachment, status: review?.status || 'EXPIRED', url: null }
      }
      if (review.status !== 'APPROVED') return { ...attachment, status: 'PENDING_REVIEW', url: null }
      const { data } = await storage.createSignedUrl(attachment.path, 15 * 60)
      return { ...attachment, status: data?.signedUrl ? 'APPROVED' : 'EXPIRED', url: data?.signedUrl || null }
    }))
    return { ...record, attachments: safeAttachments }
  }))
}

export async function getPendingMessageMedia() {
  const userId = await getUserId()
  const actor = await getUserWithSchool(userId)
  const role = actor.userRole?.role || ''
  const canReview = role === 'SUPER_ADMIN' || role === 'ADMIN' || role === 'SCHOOL_ADMIN'
  if (!canReview || (role === 'SCHOOL_ADMIN' && !canSchoolAdminAccess(actor.adminLevel, 'update', 'message'))) {
    throw new Error('Permission denied')
  }
  const items = await db.select({
    review: messageMediaReview,
    senderName: user.name,
    senderEmail: user.email,
    content: message.content,
  }).from(messageMediaReview)
    .innerJoin(user, eq(user.id, messageMediaReview.uploaderId))
    .innerJoin(message, eq(message.id, messageMediaReview.messageId))
    .where(and(
      eq(messageMediaReview.status, 'PENDING_REVIEW'),
      ...(role === 'SUPER_ADMIN' ? [] : [eq(messageMediaReview.schoolId, actor.schoolId || '')]),
    ))
    .orderBy(desc(messageMediaReview.createdAt))
    .limit(100)
  const storage = getMessageMediaAdmin().storage.from(MESSAGE_MEDIA_BUCKET)
  return Promise.all(items.map(async ({ review, senderName, senderEmail, content }) => {
    const { data } = await storage.createSignedUrl(review.storagePath, 10 * 60)
    return { ...review, senderName: senderName || senderEmail || 'User', content, reviewUrl: data?.signedUrl || null }
  }))
}

export async function reviewMessageMedia(reviewId: string, approved: boolean) {
  const userId = await getUserId()
  const actor = await getUserWithSchool(userId)
  const role = actor.userRole?.role || ''
  if (!(role === 'SUPER_ADMIN' || role === 'ADMIN' || role === 'SCHOOL_ADMIN') ||
    (role === 'SCHOOL_ADMIN' && !canSchoolAdminAccess(actor.adminLevel, 'update', 'message'))) {
    throw new Error('Permission denied')
  }
  const existing = await db.query.messageMediaReview.findFirst({ where: eq(messageMediaReview.id, reviewId) })
  if (!existing || existing.status !== 'PENDING_REVIEW') throw new Error('This media item is no longer awaiting review.')
  if (role !== 'SUPER_ADMIN' && existing.schoolId !== actor.schoolId) throw new Error('Media item not found in the active school.')
  const updated = await db.update(messageMediaReview).set({
    status: approved ? 'APPROVED' : 'REJECTED',
    reviewedBy: userId,
    reviewedAt: new Date(),
  }).where(and(eq(messageMediaReview.id, reviewId), eq(messageMediaReview.status, 'PENDING_REVIEW'))).returning({ id: messageMediaReview.id })
  if (!updated.length) throw new Error('This media item was already reviewed.')
  if (!approved) {
    const { error } = await getMessageMediaAdmin().storage.from(MESSAGE_MEDIA_BUCKET).remove([existing.storagePath])
    if (error) console.error('Rejected message media could not be removed immediately.', { reviewId, error: error.message })
    const learner = await db.query.student.findFirst({ where: eq(student.userId, existing.uploaderId) })
    await db.transaction(async (tx) => {
      await tx.insert(notificationTable).values({
        id: crypto.randomUUID(),
        userId: existing.uploaderId,
        schoolId: existing.schoolId,
        title: 'Message attachment was not approved',
        message: 'A school administrator rejected and removed an attachment from your message.',
        type: 'MESSAGE_MODERATION',
        isRead: false,
        createdAt: new Date(),
      })
      if (learner) {
        await tx.execute(sql`
          INSERT INTO public.disciplinary_records (
            id, student_id, reported_by_id, incident_date, incident_type, description, status, created_at, updated_at
          ) VALUES (
            ${crypto.randomUUID()}::uuid, ${learner.id}, ${userId}, CURRENT_DATE,
            'Messaging media policy review',
            'A message attachment was rejected by a school administrator and removed. Review the context before taking further action.',
            'PENDING', NOW(), NOW()
          )
        `)
      }
    })
  }
  revalidatePath('/dashboard/admin/disciplinary/cases')
  revalidatePath('/dashboard/super-admin/disciplinary')
  return { success: true }
}

export async function getAllUsersForMessaging() {
  const userId = await getUserId()
  const currentUser = await getUserWithSchool(userId)

  const users = await db.query.user.findMany({
    orderBy: (user, { asc }) => [asc(user.name)],
    with: {
      userRole: true
    }
  })

  return users
    .filter(u => currentUser.userRole?.role === 'SUPER_ADMIN' || (currentUser.schoolId && u.schoolId === currentUser.schoolId))
    .map(u => ({
      id: u.id,
      name: u.name,
      email: u.email,
      image: u.image,
      role: u.userRole?.role || 'USER'
    }))
}

export async function getAllSystemUsers() {
  return getAllUsersForMessaging()
}

export async function getUsersByRole(roleName: string) {
  const all = await getAllUsersForMessaging()
  return all.filter(u => u.role.toUpperCase() === roleName.toUpperCase())
}

export async function adminDeleteMessage(messageId: string) {
  const userId = await getUserId()
  const currentUser = await getUserWithSchool(userId)

  if (currentUser.userRole?.role !== 'ADMIN' && currentUser.userRole?.role !== 'SCHOOL_ADMIN' && currentUser.userRole?.role !== 'SUPER_ADMIN') {
    throw new Error('Permission denied')
  }

  const msg = await db.query.message.findFirst({
    where: eq(message.id, messageId)
  })

  if (!msg) throw new Error('Message not found')

  if (currentUser.userRole?.role !== 'SUPER_ADMIN' && currentUser.schoolId && msg.schoolId && msg.schoolId !== currentUser.schoolId) {
    throw new Error('Forbidden: Cannot delete message outside your school')
  }

  await db.delete(message).where(eq(message.id, messageId))
  return { success: true }
}

export async function adminDeleteConversation(conversationId: string) {
  const userId = await getUserId()
  const currentUser = await getUserWithSchool(userId)

  if (currentUser.userRole?.role !== 'ADMIN' && currentUser.userRole?.role !== 'SCHOOL_ADMIN' && currentUser.userRole?.role !== 'SUPER_ADMIN') {
    throw new Error('Permission denied')
  }

  const conv = await db.query.conversation.findFirst({
    where: eq(conversation.id, conversationId)
  })

  if (!conv) throw new Error('Conversation not found')

  if (currentUser.userRole?.role !== 'SUPER_ADMIN' && currentUser.schoolId && conv.schoolId && conv.schoolId !== currentUser.schoolId) {
    throw new Error('Forbidden: Cannot delete conversation outside your school')
  }

  await db.delete(conversation).where(eq(conversation.id, conversationId))
  return { success: true }
}

export async function adminSendNotification(targetUserId: string, title: string, bodyText: string, type: string = 'info') {
  const userId = await getUserId()
  const currentUser = await getUserWithSchool(userId)

  if (currentUser.userRole?.role !== 'ADMIN' && currentUser.userRole?.role !== 'SCHOOL_ADMIN' && currentUser.userRole?.role !== 'SUPER_ADMIN') {
    throw new Error('Permission denied')
  }
  assertMessageAllowed(`${title}\n${bodyText}`)

  const targetUser = await db.query.user.findFirst({
    where: eq(user.id, targetUserId)
  })

  if (!targetUser) throw new Error('Target user not found')

  if (currentUser.userRole?.role !== 'SUPER_ADMIN' && currentUser.schoolId && targetUser.schoolId && targetUser.schoolId !== currentUser.schoolId) {
    throw new Error('Forbidden: Cannot send notification to a user outside your school')
  }

  return db.insert(notificationTable).values({
    id: crypto.randomUUID(),
    userId: targetUserId,
    schoolId: currentUser.schoolId || null,
    title,
    message: bodyText,
    type,
    isRead: false,
    createdAt: new Date()
  } as any).returning()
}

export async function adminBroadcastNotification(title: string, bodyText: string, targetRole?: string) {
  const userId = await getUserId()
  const currentUser = await getUserWithSchool(userId)

  if (currentUser.userRole?.role !== 'ADMIN' && currentUser.userRole?.role !== 'SCHOOL_ADMIN' && currentUser.userRole?.role !== 'SUPER_ADMIN') {
    throw new Error('Permission denied')
  }
  assertMessageAllowed(`${title}\n${bodyText}`)

  let users = await getAllUsersForMessaging()
  if (targetRole) {
    users = users.filter(u => u.role.toUpperCase() === targetRole.toUpperCase())
  }

  const inserts = users.map(u => ({
    id: crypto.randomUUID(),
    userId: u.id,
    schoolId: currentUser.schoolId || null,
    title,
    message: bodyText,
    type: 'BROADCAST',
    isRead: false,
    createdAt: new Date()
  }))

  if (inserts.length > 0) {
    await db.insert(notificationTable).values(inserts as any)
  }

  return { success: true, count: inserts.length }
}

export async function broadcastMessage(content: string, recipientRole: string) {
  const userId = await getUserId()
  const currentUser = await getUserWithSchool(userId)

  if (currentUser.userRole?.role !== 'ADMIN' && currentUser.userRole?.role !== 'SCHOOL_ADMIN' && currentUser.userRole?.role !== 'SUPER_ADMIN') {
    throw new Error('Permission denied')
  }
  if (!content.trim()) throw new Error('Message content cannot be empty.')
  assertMessageAllowed(content)

  const targetRoles = await db.select().from(userRole).where(eq(userRole.role, recipientRole))
  const targetUserIds = targetRoles.map(r => r.userId)

  if (targetUserIds.length === 0) return

  const targetUsersList = await db.query.user.findMany({
    where: inArray(user.id, targetUserIds)
  })

  const targetUsers = targetUsersList
    .filter(u => currentUser.userRole?.role === 'SUPER_ADMIN' || (currentUser.schoolId && u.schoolId === currentUser.schoolId))

  if (targetUsers.length === 0) return

  return await db.transaction(async (tx) => {
    const convId = crypto.randomUUID()
    await tx.insert(conversation).values({
      id: convId,
      schoolId: currentUser.schoolId || null,
      type: 'BROADCAST',
      name: `Broadcast to ${recipientRole}s - ${new Date().toLocaleDateString()}`,
    })

    const participants = [
      { id: crypto.randomUUID(), conversationId: convId, userId },
      ...targetUsers.map(u => ({ id: crypto.randomUUID(), conversationId: convId, userId: u.id }))
    ]

    await tx.insert(conversationParticipant).values(participants)

    await tx.insert(message).values({
      id: crypto.randomUUID(),
      conversationId: convId,
      senderId: userId,
      schoolId: currentUser.schoolId || null,
      content,
    })

    revalidatePath('/dashboard/communication')
  })
}
