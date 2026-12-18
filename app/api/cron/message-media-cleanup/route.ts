import { timingSafeEqual } from 'node:crypto'
import { inArray } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { messageMediaReview } from '@/lib/db/schema'
import { getMessageMediaAdmin, MESSAGE_MEDIA_BUCKET, MESSAGE_MEDIA_RETENTION_MS } from '@/lib/messaging/media-storage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function isAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET
  const authorization = request.headers.get('authorization') || ''
  if (!secret || !authorization.startsWith('Bearer ')) return false
  const provided = Buffer.from(authorization.slice(7))
  const expected = Buffer.from(secret)
  return provided.length === expected.length && timingSafeEqual(provided, expected)
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const storage = getMessageMediaAdmin().storage.from(MESSAGE_MEDIA_BUCKET)
    const cutoff = Date.now() - MESSAGE_MEDIA_RETENTION_MS
    const expiredPaths = await listExpiredFiles(storage, '', cutoff)
    let removed = 0
    for (let index = 0; index < expiredPaths.length; index += 100) {
      const batch = expiredPaths.slice(index, index + 100)
      const { error } = await storage.remove(batch)
      if (error) throw new Error(`Could not remove expired message media: ${error.message}`)
      await db.update(messageMediaReview).set({ status: 'EXPIRED' })
        .where(inArray(messageMediaReview.storagePath, batch))
      removed += batch.length
    }
    return NextResponse.json({ success: true, removed, retentionDays: 6 })
  } catch (error) {
    console.error('Message media retention cleanup failed.', error)
    return NextResponse.json({ error: 'Message media cleanup failed.' }, { status: 500 })
  }
}

async function listExpiredFiles(storage: ReturnType<ReturnType<typeof getMessageMediaAdmin>['storage']['from']>, folder: string, cutoff: number): Promise<string[]> {
  const paths: string[] = []
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await storage.list(folder, { limit: 100, offset, sortBy: { column: 'created_at', order: 'asc' } })
    if (error) throw new Error(`Could not list message media: ${error.message}`)
    if (!data?.length) break
    for (const item of data) {
      const path = folder ? `${folder}/${item.name}` : item.name
      if (item.id === null) {
        const nestedPaths = await listExpiredFiles(storage, path, cutoff)
        for (const nestedPath of nestedPaths) paths.push(nestedPath)
      } else if (item.created_at && Date.parse(item.created_at) <= cutoff) {
        paths.push(path)
      }
    }
    if (data.length < 100) break
  }
  return paths
}
