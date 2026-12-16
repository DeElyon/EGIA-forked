import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { user as userTable } from '@/lib/db/schema'
import { createClient } from '@/utils/supabase/server'

export async function GET() {
  const supabase = createClient(await cookies())
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) return NextResponse.json({ error: 'Sign in to continue.' }, { status: 401 })
  const profile = await db.query.user.findFirst({
    where: eq(userTable.id, data.user.id),
    columns: { email: true, name: true, mustChangePassword: true },
  })
  if (!profile) return NextResponse.json({ error: 'Account profile was not found.' }, { status: 404 })
  return NextResponse.json({
    id: data.user.id,
    email: profile.email,
    firstName: profile.name?.trim().split(/\s+/)[0] || '',
    mustChangePassword: profile.mustChangePassword || data.user.app_metadata?.must_change_password === true,
  }, { headers: { 'Cache-Control': 'no-store' } })
}
