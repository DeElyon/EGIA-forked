import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { hasSameOrigin } from '@/lib/wallet/server'
import { createClient } from '@/utils/supabase/server'

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'Cross-origin auth requests are not allowed.' }, { status: 403 })
  const supabase = createClient(await cookies())
  const { error } = await supabase.auth.signOut()
  if (error) return NextResponse.json({ error: 'Sign out could not be completed.' }, { status: 500 })
  return NextResponse.json({ success: true })
}
