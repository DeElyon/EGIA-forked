'use server'

import { cookies } from 'next/headers'
import { eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { user as userTable } from '@/lib/db/schema'
import { getSupabaseSecretKey, getSupabaseUrl } from '@/utils/supabase/config'
import { createClient } from '@/utils/supabase/server'
import { createClient as createSupabaseAdminClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { sendPasswordChangedEmail } from '@/lib/mailer'

const passwordSchema = z.string()
  .min(8, 'Choose a password with at least 8 characters.')
  .max(128, 'Password must be 128 characters or fewer.')
  .regex(/[A-Z]/, 'Include at least one uppercase letter.')
  .regex(/[a-z]/, 'Include at least one lowercase letter.')
  .regex(/[0-9]/, 'Include at least one number.')
  .refine((value) => value !== 'default123', 'Choose a password different from the temporary password.')

export async function changeTemporaryPasswordAction(currentPasswordInput: string, passwordInput: string) {
  const currentPassword = z.string().min(1).max(256).safeParse(currentPasswordInput)
  if (!currentPassword.success) return { success: false as const, error: 'Enter your current password.' }
  const parsed = passwordSchema.safeParse(passwordInput)
  if (!parsed.success) return { success: false as const, error: parsed.error.issues[0]?.message || 'Choose a valid password.' }

  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)
  const { data, error: authError } = await supabase.auth.getUser()
  if (authError || !data.user) return { success: false as const, error: 'Sign in with your temporary password to continue.' }

  const profile = await db.query.user.findFirst({
    where: eq(userTable.id, data.user.id),
    columns: { mustChangePassword: true, email: true, name: true },
  })
  if (!profile) return { success: false as const, error: 'Account profile was not found.' }
  // Either store can remain authoritative after a partial failure. Keep the
  // action retryable if the password changed but a later write did not finish.
  const requiresPasswordChange = profile.mustChangePassword
    || data.user.app_metadata?.must_change_password === true
  if (!requiresPasswordChange) {
    return { success: false as const, error: 'This account does not require a temporary password change.' }
  }

  const secretKey = getSupabaseSecretKey()
  if (!secretKey) return { success: false as const, error: 'Password setup is temporarily unavailable.' }

  const { error: currentPasswordError } = await supabase.auth.signInWithPassword({
    email: data.user.email || profile.email,
    password: currentPassword.data,
  })
  if (currentPasswordError) return { success: false as const, error: 'Your current password is incorrect.' }

  const { error: updateError } = await supabase.auth.updateUser({ password: parsed.data })
  if (updateError) return { success: false as const, error: updateError.message }

  // Clear the database flag while the Supabase app-metadata gate is still on.
  // A failure here leaves the user blocked and able to retry with the new password.
  await db.update(userTable)
    .set({ mustChangePassword: false, firstLoginAt: sql`coalesce(${userTable.firstLoginAt}, now())`, updatedAt: new Date() })
    .where(eq(userTable.id, data.user.id))

  const admin = createSupabaseAdminClient(getSupabaseUrl(), secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { error: metadataError } = await admin.auth.admin.updateUserById(data.user.id, {
    app_metadata: { ...data.user.app_metadata, must_change_password: false },
    user_metadata: { ...data.user.user_metadata, must_change_password: false },
  })
  if (metadataError) {
    console.error('Could not clear forced-password-change account metadata.', { userId: data.user.id, error: metadataError })
    return { success: false as const, error: 'Your password was updated, but account activation could not be completed. Please retry.' }
  }

  const { error: refreshError } = await supabase.auth.refreshSession()
  if (refreshError) {
    console.error('Could not refresh session after temporary password change.', { userId: data.user.id, error: refreshError })
    return { success: false as const, error: 'Password updated. Sign in again with your new password to continue.' }
  }

  try {
    await sendPasswordChangedEmail({ to: profile.email, name: profile.name || profile.email })
  } catch (emailError) {
    console.error('Password-change confirmation email could not be delivered.', { userId: data.user.id, error: emailError })
  }

  return { success: true as const }
}
