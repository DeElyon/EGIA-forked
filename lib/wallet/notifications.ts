import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import { notification, walletLockToken } from '@/lib/db/schema'
import { sendWalletEventEmail, sendWalletLockSecurityEmail } from '@/lib/mailer'
import { sendPushNotification } from '@/lib/services/notifications'
import type { getWalletContext } from '@/lib/wallet/server'

type WalletContext = Awaited<ReturnType<typeof getWalletContext>>

export async function notifyWalletPinLockout(context: WalletContext) {
  const token = randomBytes(32).toString('base64url')
  const schoolId = context.schoolId
  await db.insert(walletLockToken).values({
    id: randomUUID(),
    userId: context.userId,
    tokenHash: createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  })

  const title = 'Wallet withdrawal security lock'
  const message = 'Three incorrect withdrawal PIN attempts were detected. Withdrawals are locked for 15 minutes.'
  await db.insert(notification).values({
    id: randomUUID(),
    userId: context.userId,
    schoolId,
    title,
    message,
    type: 'WALLET_SECURITY',
    metadata: { lockoutMinutes: 15 },
    actionUrl: '/dashboard',
  })

  const deliveries = await Promise.allSettled([
    sendWalletLockSecurityEmail({ to: context.email, name: context.name, token }),
    sendPushNotification({
      userId: context.userId,
      eventKey: `wallet-pin-lockout:${context.userId}:${Date.now()}`,
      title,
      body: message,
      type: 'WALLET_SECURITY',
      data: { lockoutMinutes: 15 },
      link: '/dashboard',
    }),
  ])
  for (const delivery of deliveries) {
    if (delivery.status === 'rejected') {
      console.error('Wallet lockout notification delivery failed.', delivery.reason)
    }
  }
}

export async function notifyWalletEvent(input: {
  schoolId: string
  recipients: Array<{ userId: string; email?: string | null; name?: string | null }>
  title: string
  message: string
  type: string
  link: string
  reference: string
}) {
  const recipients = [...new Map(input.recipients.map((recipient) => [recipient.userId, recipient])).values()]
  for (const recipient of recipients) {
    try {
      await db.insert(notification).values({
        id: randomUUID(),
        userId: recipient.userId,
        schoolId: input.schoolId,
        title: input.title,
        message: input.message,
        type: input.type,
        metadata: { reference: input.reference },
        actionUrl: input.link,
      })
    } catch (error) {
      console.error('Wallet in-app notification could not be saved.', { reference: input.reference, userId: recipient.userId, error })
    }

    const deliveries = await Promise.allSettled([
      sendPushNotification({
        userId: recipient.userId,
        eventKey: `wallet:${input.reference}:${recipient.userId}`,
        title: input.title,
        body: input.message,
        type: input.type,
        data: { reference: input.reference },
        link: input.link,
      }),
      ...(recipient.email ? [sendWalletEventEmail({
        to: recipient.email,
        name: recipient.name || 'EL Learners user',
        subject: input.title,
        message: input.message,
      })] : []),
    ])
    for (const delivery of deliveries) {
      if (delivery.status === 'rejected') {
        console.error('Wallet notification delivery failed.', { reference: input.reference, userId: recipient.userId, error: delivery.reason })
      }
    }
  }
}
