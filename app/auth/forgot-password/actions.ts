'use server'

import { createHash, randomBytes } from 'node:crypto'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { createClient as createSupabaseAdminClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { rateLimit } from '@/lib/rate-limit'
import { db } from '@/lib/db'
import { passwordResetGrants, user as userTable } from '@/lib/db/schema'
import { generateOtp, storeOtp, verifyOtp } from '@/lib/otp'
import { sendOtpEmail, sendPasswordChangedEmail } from '@/lib/mailer'
import { getSupabaseSecretKey, getSupabaseUrl } from '@/utils/supabase/config'

const emailSchema = z.string().trim().email().max(254)
const passwordSchema = z.string()
  .min(12, 'Choose a password with at least 12 characters.')
  .max(128, 'Password must be 128 characters or fewer.')

function hashResetToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export async function requestPasswordResetOtpAction(emailInput: string) {
  const parsedEmail = emailSchema.safeParse(emailInput)
  if (!parsedEmail.success) {
    return { success: false as const, error: 'Enter a valid email address.' }
  }

  const email = parsedEmail.data.toLowerCase()
  const limit = rateLimit(`password-reset:${email}`, 3, 15 * 60)
  if (!limit.allowed) {
    return { success: false as const, error: 'Too many requests. Please try again later.' }
  }

  try {
    const account = await db.query.user.findFirst({
      where: eq(userTable.email, email),
      columns: { id: true },
    })
    // Keep the response identical for known and unknown addresses.
    if (!account) {
      return {
        success: true as const,
        message: 'If an account matches that email, a verification code has been sent.',
      }
    }

    const otp = generateOtp()
    await storeOtp(email, otp, 'PASSWORD_RESET')
    await sendOtpEmail(email, otp)
    return {
      success: true as const,
      message: 'If an account matches that email, a verification code has been sent.',
    }
  } catch (error) {
    console.error('Password reset verification email could not be sent.', error)
    return {
      success: true as const,
      message: 'If an account matches that email, a verification code has been sent.',
    }
  }
}

export async function verifyPasswordResetOtpAction(emailInput: string, otpInput: string) {
  const parsedEmail = emailSchema.safeParse(emailInput)
  const otp = otpInput.trim()
  if (!parsedEmail.success || !/^\d{6}$/.test(otp)) {
    return { success: false as const, error: 'Enter the email address and six-digit code.' }
  }

  const email = parsedEmail.data.toLowerCase()
  const result = await verifyOtp(email, otp, 'PASSWORD_RESET')
  if (!result.ok) {
    return { success: false as const, error: 'That code is invalid or expired. Request a new code and try again.' }
  }

  const resetToken = randomBytes(32).toString('base64url')
  try {
    await db.insert(passwordResetGrants).values({
      id: randomBytes(16).toString('hex'),
      email,
      tokenHash: hashResetToken(resetToken),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    })
  } catch (error) {
    console.error('Could not create password reset authorization grant.', error)
    return { success: false as const, error: 'Password recovery is temporarily unavailable. Request a new code.' }
  }

  return { success: true as const, resetToken }
}

export async function resetPasswordWithGrantAction(tokenInput: string, passwordInput: string) {
  const parsedPassword = passwordSchema.safeParse(passwordInput)
  const token = tokenInput.trim()
  if (!parsedPassword.success) {
    return { success: false as const, error: parsedPassword.error.issues[0]?.message || 'Choose a valid password.' }
  }
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) {
    return { success: false as const, error: 'Password reset authorization is invalid or expired. Request a new code.' }
  }

  const now = new Date()
  const [candidateGrant] = await db.select({ email: passwordResetGrants.email })
    .from(passwordResetGrants)
    .where(and(
      eq(passwordResetGrants.tokenHash, hashResetToken(token)),
      isNull(passwordResetGrants.usedAt),
      gt(passwordResetGrants.expiresAt, now),
    ))
    .limit(1)

  if (!candidateGrant) {
    return { success: false as const, error: 'Password reset authorization is invalid or expired. Request a new code.' }
  }

  const account = await db.query.user.findFirst({
    where: eq(userTable.email, candidateGrant.email),
    columns: { id: true, email: true, name: true },
  })
  const secretKey = account ? getSupabaseSecretKey() : null
  if (account && !secretKey) {
    console.error('Supabase admin credentials are unavailable for password recovery.')
    return { success: false as const, error: 'Password recovery is temporarily unavailable. Request a new code.' }
  }

  const [grant] = await db.update(passwordResetGrants)
    .set({ usedAt: now })
    .where(and(
      eq(passwordResetGrants.tokenHash, hashResetToken(token)),
      isNull(passwordResetGrants.usedAt),
      gt(passwordResetGrants.expiresAt, now),
    ))
    .returning({ email: passwordResetGrants.email })

  if (!grant) {
    return { success: false as const, error: 'Password reset authorization is invalid or expired. Request a new code.' }
  }

  // Keep the response the same for addresses without an application account.
  if (!account) return { success: true as const }
  if (!secretKey) {
    return { success: false as const, error: 'Password recovery is temporarily unavailable. Request a new code.' }
  }

  const supabaseAdmin = createSupabaseAdminClient(getSupabaseUrl(), secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { error } = await supabaseAdmin.auth.admin.updateUserById(account.id, {
    password: parsedPassword.data,
  })
  if (error) {
    console.error('Supabase Auth password recovery failed.', { userId: account.id, error })
    await db.update(passwordResetGrants)
      .set({ usedAt: null })
      .where(and(
        eq(passwordResetGrants.tokenHash, hashResetToken(token)),
        eq(passwordResetGrants.usedAt, now),
      ))
    return { success: false as const, error: 'Password could not be updated. Request a new code and try again.' }
  }

  try {
    await sendPasswordChangedEmail({ to: account.email, name: account.name || account.email })
  } catch (error) {
    console.error('Password changed notification could not be sent.', { userId: account.id, error })
  }

  return { success: true as const }
}
