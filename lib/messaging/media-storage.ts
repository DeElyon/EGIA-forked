import 'server-only'

import { createClient } from '@supabase/supabase-js'
import { getSupabaseSecretKey, getSupabaseUrl } from '@/utils/supabase/config'

export const MESSAGE_MEDIA_BUCKET = 'message-media'
export const MESSAGE_MEDIA_MAX_BYTES = 50 * 1024 * 1024
export const MESSAGE_MEDIA_RETENTION_MS = 6 * 24 * 60 * 60 * 1000

export function getMessageMediaAdmin() {
  const key = getSupabaseSecretKey()
  if (!key) throw new Error('Private message storage is not configured.')
  return createClient(getSupabaseUrl(), key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

export function inspectMessageMedia(bytes: Uint8Array): { contentType: string; extension: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: 'image/jpeg', extension: 'jpg' }
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return { contentType: 'image/png', extension: 'png' }
  }
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') {
    return { contentType: 'image/webp', extension: 'webp' }
  }
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(4, 8)) === 'ftyp') {
    return { contentType: 'video/mp4', extension: 'mp4' }
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { contentType: 'video/webm', extension: 'webm' }
  }
  return null
}

export function safeAttachmentName(name: string) {
  const trimmed = [...name.trim()]
    .map((character) => {
      const code = character.charCodeAt(0)
      return character === '/' || character === '\\' || code < 32 || code === 127 ? '_' : character
    })
    .join('')
    .slice(0, 120)
  return trimmed || 'attachment'
}
