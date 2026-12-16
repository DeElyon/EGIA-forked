import { NextResponse } from 'next/server'
import { z } from 'zod'
import { hasSameOrigin } from '@/lib/wallet/server'
import { changeTemporaryPasswordAction } from '@/app/auth/change-password/actions'

const schema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(8).max(128),
}).strict()

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin auth requests are not allowed.' }, { status: 403 })
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Provide your current password and a valid new password.' }, { status: 400 })
  const result = await changeTemporaryPasswordAction(parsed.data.currentPassword, parsed.data.newPassword)
  return NextResponse.json(result, { status: result.success ? 200 : 400 })
}
