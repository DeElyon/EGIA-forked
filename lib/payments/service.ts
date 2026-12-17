import { db, sqlClient } from '@/lib/db'
import { payment, schoolRegistrationApplication, schoolRegistrationBatches, student, school, transactionLedger, transactions, paymentWebhookLogs, paymentInstallment, walletAccount, walletTransaction, user as userTable, userRole, parent as parentTable } from '@/lib/db/schema'
import { eq, and, inArray, sql } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import {
  paystackAmountMatches,
  validatePaystackWebhook,
  validPaystackSignature
} from './paystack-security'
import { checkOrAcquireIdempotency, completeIdempotencyKey, failIdempotencyKey } from '@/lib/idempotency'
import { completeLearnAiPurchase } from '@/lib/learn-ai'
import { notifyPaymentConfirmed, notifyPaymentStatus } from '@/lib/payments/notifications'
import { allocatePaymentAcrossInstallments } from '@/lib/payments/installments'
import { calculateSchoolRegistrationTotal } from '@/lib/school-registration'
import { matchesPaystackWalletFunding } from '@/lib/wallet/paystack-fees'
import { paystackApiUrl } from '@/lib/payments/paystack-url'
import { createClient as createSupabaseAdminClient } from '@supabase/supabase-js'
import { getSupabaseSecretKey, getSupabaseUrl } from '@/utils/supabase/config'
import { sendSchoolAccountEmail } from '@/lib/mailer'
import { completeMemberReferralInTransaction, completeSchoolReferral } from '@/lib/referrals'
import { formatFullName } from '@/lib/user/name'

export { validPaystackSignature, validatePaystackWebhook, paystackAmountMatches }

export interface InitializePaymentParams {
  amount: number // In Naira
  customerEmail: string
  customerName: string
  customerPhone: string
  currency?: string
  reference?: string
  studentId?: string
  feeType?: string
  description?: string
  schoolId?: string | null
  parentId?: string | null
  termId?: string | null
  installmentId?: string
  callbackUrl?: string
  redirectUrl?: string
  metadata?: Record<string, unknown>
}

export interface PaymentVerificationParams {
  reference: string
  expectedAmount?: number
  expectedCurrency?: string
}

export type WebhookProcessResult =
  | { success: true; event?: string; reference?: string; note?: string }
  | { success: false; error: string }

async function syncSchoolRegistrationLedger(
  schoolId: string,
  reference: string,
  status: 'PENDING' | 'SUCCESS' | 'FAILED',
) {
  const now = new Date()
  await db.insert(transactionLedger).values({
    id: randomUUID(),
    schoolId,
    type: 'REGISTRATION_FEE',
    direction: 'IN',
    amount: '30161.25',
    currency: 'NGN',
    reference,
    gateway: 'PAYSTACK',
    status,
    description: 'School registration fee payment',
    confirmationMethod: 'PAYSTACK_AUTO',
    metadata: { paymentType: 'SCHOOL_REGISTRATION' },
    createdAt: now,
    updatedAt: now,
  }).onConflictDoUpdate({
    target: transactionLedger.reference,
    set: { status, updatedAt: now },
  })
}

async function activateInitialSchoolSubscription(schoolId: string) {
  const paidAt = new Date()
  const registrationDueDate = new Date(paidAt.getTime() + 60 * 24 * 60 * 60 * 1000)
  await db.update(school).set({
    paymentStatus: 'PAID',
    registrationPaidAt: paidAt,
    registrationDueDate,
    updatedAt: paidAt,
  }).where(and(eq(school.id, schoolId), eq(school.paymentStatus, 'PENDING')))
  await completeSchoolReferral(schoolId)
}

export async function createStudentPaymentRecord(params: {
  studentId: string
  parentId?: string | null
  termId?: string | null
  amount: number
  feeType: string
  description?: string
  schoolId?: string
  reference?: string
  installmentId?: string
}) {
  const reference = params.reference || `pay_${randomUUID()}`
  const now = new Date()

  return db.transaction(async (tx) => {
    const [record] = await tx.insert(payment).values({
      id: randomUUID(),
      studentId: params.studentId,
      parentId: params.parentId,
      termId: params.termId,
      amount: params.amount.toString(),
      feeType: params.feeType,
      description: params.description || `Payment for ${params.feeType}`,
      paymentMethod: 'PAYSTACK',
      status: 'pending',
      transactionReference: reference,
      paymentDate: now,
      schoolId: params.schoolId,
      createdAt: now,
      updatedAt: now,
    }).returning()

    if (record.schoolId) {
      await tx.insert(transactionLedger).values({
        id: randomUUID(),
        schoolId: record.schoolId,
        studentId: record.studentId,
        type: record.feeType?.toLowerCase().includes('registration') ? 'REGISTRATION_FEE' : 'FEE_PAYMENT',
        direction: 'IN',
        amount: record.amount,
        currency: 'NGN',
        reference,
        gateway: 'PAYSTACK',
        status: 'PENDING',
        description: record.description,
        confirmationMethod: 'PAYSTACK_AUTO',
        metadata: { paymentId: record.id, feeType: record.feeType },
        createdAt: now,
        updatedAt: now,
      }).onConflictDoNothing()
    }

    if (params.installmentId) {
      const linked = await tx.update(paymentInstallment)
        .set({ paymentId: record.id })
        .where(and(
          eq(paymentInstallment.id, params.installmentId),
          eq(paymentInstallment.status, 'processing'),
          eq(paymentInstallment.studentId, params.studentId),
        ))
        .returning({ id: paymentInstallment.id })
      if (!linked.length) throw new Error('This installment is already being processed or is no longer available.')
    }

    return record
  })
}

/**
 * Initializes a transaction with Paystack Checkout API.
 * Amount is converted from Naira to Kobo (multiply by 100).
 */
export async function initializePaystackPayment(params: InitializePaymentParams) {
  const secretKey = process.env.PAYSTACK_SECRET_KEY
  if (!secretKey) {
    throw new Error('Online payment service is unavailable because its secret key is not configured.')
  }

  if (!Number.isFinite(params.amount) || params.amount <= 0 || Math.round(params.amount * 100) <= 0) {
    throw new Error('Payment amount must be a positive amount in Naira.')
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(params.customerEmail)) {
    throw new Error('A valid payer email address is required.')
  }
  if (!params.customerName.trim()) {
    throw new Error('A full payer name is required.')
  }
  if (!/^\+?[0-9]{10,15}$/.test(params.customerPhone.trim())) {
    throw new Error('A valid payer phone number is required.')
  }
  if (params.currency && params.currency.toUpperCase() !== 'NGN') {
    throw new Error('This payment flow only supports NGN.')
  }

  const reference = params.reference || `pstk-${randomUUID()}`
  const currency = params.currency || 'NGN'
  const configuredSiteUrl = process.env.NEXT_SITE_URL || process.env.NEXT_PUBLIC_SITE_URL
  if (process.env.NODE_ENV === 'production' && !configuredSiteUrl) {
    throw new Error('NEXT_PUBLIC_SITE_URL must be configured for payment redirects in production.')
  }
  const siteUrl = configuredSiteUrl || 'http://localhost:3000'
  const callbackUrl = params.callbackUrl || `${siteUrl.replace(/\/$/, '')}/payment/return`
  const redirectUrl = params.redirectUrl || callbackUrl
  try {
    if (new URL(redirectUrl).origin !== new URL(siteUrl).origin) {
      throw new Error('Payment callback URL must use the configured application origin.')
    }
  } catch {
    throw new Error('A valid same-origin payment callback URL is required.')
  }

  // Create pending payment record in DB if studentId is provided
  let paymentRecord: Awaited<ReturnType<typeof createStudentPaymentRecord>> | null = null
  if (params.studentId && params.feeType) {
    paymentRecord = await createStudentPaymentRecord({
      studentId: params.studentId,
      amount: params.amount,
      feeType: params.feeType,
      description: params.description,
      schoolId: params.schoolId || undefined,
      parentId: params.parentId || undefined,
      termId: params.termId || undefined,
      reference,
      installmentId: params.installmentId,
    })
  }
  if (params.schoolId && params.feeType === 'SCHOOL_REGISTRATION') {
    await syncSchoolRegistrationLedger(params.schoolId, reference, 'PENDING')
  }

  let checkoutUrl: string
  try {
    const koboAmount = Math.round(params.amount * 100)

    const payload = {
      email: params.customerEmail,
      amount: koboAmount,
      reference,
      currency,
      callback_url: redirectUrl,
      metadata: {
        ...(params.metadata || {}),
        customer_name: params.customerName.trim(),
        customer_phone: params.customerPhone.trim(),
        student_id: params.studentId,
        fee_type: params.feeType,
        school_id: params.schoolId,
        custom_fields: [
          {
            display_name: 'Customer Name',
            variable_name: 'customer_name',
            value: params.customerName.trim(),
          },
          {
            display_name: 'Customer Phone',
            variable_name: 'customer_phone',
            value: params.customerPhone.trim(),
          },
          ...(params.feeType ? [{
            display_name: 'Fee Type',
            variable_name: 'fee_type',
            value: params.feeType,
          }] : []),
        ]
      }
    }

    const res = await fetch(paystackApiUrl('/transaction/initialize'), {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    })

    const paystackData = await res.json()

    if (!res.ok || !paystackData.status || !paystackData.data?.authorization_url) {
      throw new Error('Payment could not be initialized. Please try again.')
    }

    checkoutUrl = paystackData.data.authorization_url
  } catch (error) {
    if (paymentRecord) {
      await markPaymentFailed(paymentRecord.id)
    }
    if (params.schoolId && params.feeType === 'SCHOOL_REGISTRATION') {
      await syncSchoolRegistrationLedger(params.schoolId, reference, 'FAILED')
    }
    throw error
  }

  if (paymentRecord) await notifyPaymentStatus(paymentRecord.id, 'processing')

  return {
    checkoutUrl,
    authorizationUrl: checkoutUrl,
    reference,
    paymentId: paymentRecord?.id || null,
    amount: params.amount,
    currency,
  }
}

/**
 * Verifies transaction directly with Paystack API.
 * Idempotently updates payment, school, application, and transaction tables.
 */
export async function verifyPaystackPayment(params: PaymentVerificationParams) {
  const { reference, expectedAmount, expectedCurrency = 'NGN' } = params
  if (typeof reference !== 'string' || reference.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(reference)) {
    return { success: false, status: 'failed', error: 'Invalid payment reference.' }
  }
  const secretKey = process.env.PAYSTACK_SECRET_KEY

  const paymentRec = await db.query.payment.findFirst({
    where: eq(payment.transactionReference, reference)
  })

  const appRec = await db.query.schoolRegistrationApplication.findFirst({
    where: eq(schoolRegistrationApplication.paymentReference, reference)
  })

  const transactionRec = await db.query.transactions.findFirst({
    where: eq(transactions.reference, reference)
  })

  const walletFundingRec = await db.query.walletTransaction.findFirst({
    where: and(
      eq(walletTransaction.reference, reference),
      eq(walletTransaction.type, 'WALLET_FUNDING'),
    )
  })

  let schoolRec = await db.query.school.findFirst({
    where: eq(school.paymentReference, reference)
  })

  if (!schoolRec && appRec?.schoolId) {
    schoolRec = (await db.query.school.findFirst({
      where: eq(school.id, appRec.schoolId)
    })) || undefined
  }

  if (!paymentRec && !appRec && !schoolRec && !transactionRec && !walletFundingRec) {
    return { success: false, status: 'failed', error: 'No matching payment record was found.' }
  }
  if (paymentRec && (typeof paymentRec.status !== 'string' || !['pending', 'success'].includes(paymentRec.status.toLowerCase()))) {
    return { success: false, status: 'failed', error: 'This payment reference is no longer pending.' }
  }
  if (appRec && !['PENDING', 'SUCCESS'].includes(appRec.paymentStatus.toUpperCase())) {
    return { success: false, status: 'failed', error: 'This school application payment is no longer pending.' }
  }
  if (schoolRec && !['PENDING', 'PAID'].includes(schoolRec.paymentStatus.toUpperCase())) {
    return { success: false, status: 'failed', error: 'This school payment is no longer pending.' }
  }
  if (transactionRec && !['pending', 'success'].includes(transactionRec.status.toLowerCase())) {
    return { success: false, status: 'failed', error: 'This payment reference is no longer pending.' }
  }
  if (walletFundingRec && !['PENDING', 'SUCCESS'].includes(walletFundingRec.status)) {
    return { success: false, status: 'failed', error: 'This wallet funding reference is no longer pending.' }
  }

  const schoolCode = schoolRec?.code || undefined
  const schoolName = schoolRec?.name || appRec?.schoolName || undefined

  if (!secretKey) {
    return { success: false, status: 'failed', schoolCode, schoolName, error: 'Payment service is not configured.' }
  }

  const res = await fetch(paystackApiUrl(`/transaction/verify/${encodeURIComponent(reference)}`), {
    headers: { Authorization: `Bearer ${secretKey}` },
    signal: AbortSignal.timeout(15000),
  })

  if (!res.ok) {
    console.warn('Payment verification request failed with status:', res.status)
    return { success: false, status: 'failed', schoolCode, schoolName, error: 'Payment verification could not be completed. Please try again.' }
  }

  const json = await res.json()
  if (!json.status || !json.data) {
    return { success: false, status: 'failed', schoolCode, schoolName, error: 'Payment verification could not be completed.' }
  }

  const data = json.data
  const status = (data.status || '').toLowerCase()
  const amountInNaira = typeof data.amount === 'number' ? data.amount / 100 : Number(data.amount) / 100

  if (status === 'success') {
    const requiredAmount = expectedAmount ?? (paymentRec
      ? Number(paymentRec.amount)
      : transactionRec
        ? Number(transactionRec.amount)
        : walletFundingRec
          ? Number(walletFundingRec.amount)
          : (schoolRec || appRec) ? 30161.25 : undefined)
    if (requiredAmount !== undefined && !walletFundingRec && !paystackAmountMatches(data.amount, requiredAmount)) {
      return { success: false, status: 'failed', schoolCode, schoolName, error: 'Verified payment amount does not match the required total.' }
    }
    const walletFeeBreakdown = walletFundingRec
      ? matchesPaystackWalletFunding(data.amount, data.fees, Number(walletFundingRec.amount), data.requested_amount)
      : null
    if (walletFeeBreakdown && !walletFeeBreakdown.matches) {
      return { success: false, status: 'failed', schoolCode, schoolName, error: 'Verified payment amount or fee does not match the wallet funding request.' }
    }
    if (data.reference !== reference) {
      return { success: false, status: 'failed', schoolCode, schoolName, error: 'Verified payment reference does not match.' }
    }
    if (typeof data.currency !== 'string' || data.currency.toUpperCase() !== expectedCurrency.toUpperCase()) {
      return { success: false, status: 'failed', schoolCode, schoolName, error: 'Verified payment currency does not match.' }
    }

    if (paymentRec) {
      await markPaymentSuccessful(paymentRec.id, data.id?.toString() || data.reference)
    }
    if (transactionRec) {
      await db.update(transactions)
        .set({ status: 'success', updatedAt: new Date() })
        .where(and(eq(transactions.id, transactionRec.id), eq(transactions.status, 'pending')))
      const metadata = transactionRec.metadata as Record<string, unknown> | null
      if (typeof metadata?.paymentType === 'string' && metadata.paymentType.startsWith('ADULT_EDUCATION_')) {
        const adultEducation = await import('@/app/actions/adult-education')
        await adultEducation.fulfillAdultEducationPayment(reference, transactionRec.amount, metadata)
      }
      if (metadata?.paymentType === 'SCHOOL_BULK_REGISTRATION') {
        const completedBatch = await completeSchoolRegistrationBatch(reference, 'SUCCESS')
        if (!completedBatch) {
          return { success: false, status: 'failed', schoolCode, schoolName, error: 'The student registration batch could not be verified.' }
        }
      }
    }
    if (walletFundingRec) {
      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM public.wallet_account WHERE id = ${walletFundingRec.walletId} FOR UPDATE`)
        const [pendingFunding] = await tx.select({ id: walletTransaction.id, amount: walletTransaction.amount, status: walletTransaction.status })
          .from(walletTransaction)
          .where(and(
            eq(walletTransaction.reference, reference),
            eq(walletTransaction.type, 'WALLET_FUNDING'),
          ))
          .limit(1)
        if (!pendingFunding) return
        if (pendingFunding.status === 'SUCCESS') return
        await tx.update(walletAccount).set({
          balance: sql`${walletAccount.balance} + ${pendingFunding.amount}`,
          updatedAt: new Date(),
        }).where(eq(walletAccount.id, walletFundingRec.walletId))
        await tx.update(walletTransaction).set({
          status: 'SUCCESS',
          paystackFees: walletFeeBreakdown?.feesNaira.toFixed(2),
          amountCharged: walletFeeBreakdown?.amountChargedNaira.toFixed(2),
          amountRequested: Number(pendingFunding.amount).toFixed(2),
          metadata: {
            ...(walletFundingRec.metadata as Record<string, unknown> | null || {}),
            paystackTransactionId: data.id?.toString() || null,
            verifiedAt: new Date().toISOString(),
          },
          updatedAt: new Date(),
        }).where(eq(walletTransaction.id, pendingFunding.id))
      })
    }
    if (schoolRec) {
      await activateInitialSchoolSubscription(schoolRec.id)
      await db.update(schoolRegistrationApplication).set({ paymentStatus: 'SUCCESS', updatedAt: new Date() }).where(eq(schoolRegistrationApplication.schoolId, schoolRec.id))
    }
    const registrationSchoolId = schoolRec?.id || appRec?.schoolId
    if (registrationSchoolId) {
      await syncSchoolRegistrationLedger(registrationSchoolId, reference, 'SUCCESS')
    }
  } else if (status === 'failed' || status === 'abandoned') {
    if (paymentRec) {
      await markPaymentFailed(paymentRec.id)
    }
    if (transactionRec) {
      await db.update(transactions)
        .set({ status: 'failed', updatedAt: new Date() })
        .where(and(eq(transactions.id, transactionRec.id), eq(transactions.status, 'pending')))
      const metadata = transactionRec.metadata as Record<string, unknown> | null
      if (metadata?.paymentType === 'SCHOOL_BULK_REGISTRATION') {
        await completeSchoolRegistrationBatch(reference, 'FAILED')
      }
    }
    if (walletFundingRec) {
      await db.update(walletTransaction)
        .set({ status: 'FAILED', updatedAt: new Date() })
        .where(and(
          eq(walletTransaction.id, walletFundingRec.id),
          eq(walletTransaction.status, 'PENDING'),
        ))
    }
    if (schoolRec) {
      await db.update(school).set({ paymentStatus: 'FAILED', updatedAt: new Date() }).where(and(eq(school.id, schoolRec.id), eq(school.paymentStatus, 'PENDING')))
      await db.update(schoolRegistrationApplication).set({ paymentStatus: 'FAILED', updatedAt: new Date() }).where(and(eq(schoolRegistrationApplication.schoolId, schoolRec.id), eq(schoolRegistrationApplication.paymentStatus, 'PENDING')))
    }
    const registrationSchoolId = schoolRec?.id || appRec?.schoolId
    if (registrationSchoolId) {
      await syncSchoolRegistrationLedger(registrationSchoolId, reference, 'FAILED')
    }
  }

  return {
    success: status === 'success',
    status,
    payment: paymentRec ? { amount: paymentRec.amount, feeType: paymentRec.feeType } : null,
    schoolCode,
    schoolName,
    data: {
      reference: data.reference,
      status: data.status,
      amount: amountInNaira,
      currency: data.currency,
      paidAt: data.paid_at,
    }
  }
}

/** Applies a verified school renewal exactly once, independent of the browser callback. */
export async function completeSchoolRenewalTransaction(reference: string) {
  return db.transaction(async (tx) => {
    const transactionRecord = await tx.query.transactions.findFirst({
      where: eq(transactions.reference, reference),
    })
    const metadata = transactionRecord?.metadata as Record<string, unknown> | null
    const schoolId = typeof metadata?.schoolId === 'string' ? metadata.schoolId : ''
    if (!transactionRecord || transactionRecord.status !== 'success' ||
      metadata?.paymentType !== 'SCHOOL_REGISTRATION_RENEWAL' || !schoolId ||
      Number(transactionRecord.amount) !== 30161.25 || transactionRecord.currency !== 'NGN') {
      return { success: false as const, error: 'No verified school renewal transaction was found.' }
    }

    // Serialize renewals for the same billing window so parallel webhook and
    // browser-confirmation requests cannot charge the same period twice.
    await tx.execute(sql`SELECT id FROM public.school WHERE id = ${schoolId} FOR UPDATE`)

    const existingLedger = await tx.query.transactionLedger.findFirst({
      where: eq(transactionLedger.reference, reference),
    })
    if (existingLedger) {
      if (existingLedger.status !== 'SUCCESS') {
        return { success: false as const, error: 'School renewal ledger entry is not in a successful state.' }
      }
      const existingSchool = await tx.query.school.findFirst({ where: eq(school.id, schoolId) })
      return {
        success: true as const,
        schoolId,
        nextDueDate: existingSchool?.registrationDueDate || new Date(),
        alreadyProcessed: true,
      }
    }

    const schoolRecord = await tx.query.school.findFirst({ where: eq(school.id, schoolId) })
    if (!schoolRecord) return { success: false as const, error: 'School renewal target no longer exists.' }

    const now = new Date()
    const previousDueDate = schoolRecord.registrationDueDate
      ? new Date(schoolRecord.registrationDueDate).getTime()
      : (schoolRecord.registrationPaidAt || schoolRecord.createdAt).getTime() + 60 * 24 * 60 * 60 * 1000
    const renewalDueAt = typeof metadata.renewalDueAt === 'string' ? Date.parse(metadata.renewalDueAt) : previousDueDate
    const legacyTransactionIsForCurrentPeriod = typeof metadata.renewalDueAt !== 'string' && transactionRecord.createdAt.getTime() >= previousDueDate
    if (!Number.isFinite(renewalDueAt) || renewalDueAt !== previousDueDate || now.getTime() < previousDueDate ||
      (typeof metadata.renewalDueAt !== 'string' && !legacyTransactionIsForCurrentPeriod)) {
      return { success: false as const, error: 'This renewal payment is no longer due for the current billing period.' }
    }
    const nextDueDate = new Date(Math.max(now.getTime(), previousDueDate) + 60 * 24 * 60 * 60 * 1000)

    const [ledgerEntry] = await tx.insert(transactionLedger).values({
      id: randomUUID(),
      schoolId,
      type: 'REGISTRATION_FEE',
      direction: 'IN',
      amount: '30161.25',
      currency: 'NGN',
      reference,
      gateway: 'PAYSTACK',
      status: 'SUCCESS',
      description: 'Bi-monthly School Registration Renewal Fee Payment',
      confirmationMethod: 'PAYSTACK_AUTO',
      createdAt: now,
      updatedAt: now,
    }).onConflictDoNothing().returning({ id: transactionLedger.id })

    if (!ledgerEntry) {
      const currentSchool = await tx.query.school.findFirst({ where: eq(school.id, schoolId) })
      return {
        success: true as const,
        schoolId,
        nextDueDate: currentSchool?.registrationDueDate || now,
        alreadyProcessed: true,
      }
    }

    await tx.update(school).set({
      paymentStatus: 'PAID',
      registrationPaidAt: now,
      registrationDueDate: nextDueDate,
      updatedAt: now,
    }).where(eq(school.id, schoolId))

    return { success: true as const, schoolId, nextDueDate, alreadyProcessed: false }
  })
}

export async function completeSchoolRegistrationBatch(reference: string, outcome: 'SUCCESS' | 'FAILED') {
  const batch = await db.query.schoolRegistrationBatches.findFirst({
    where: eq(schoolRegistrationBatches.paymentReference, reference),
  })
  if (!batch) return false
  if (batch.status === 'PAID') return outcome === 'SUCCESS'

  if (outcome === 'FAILED') {
    await db.update(schoolRegistrationBatches)
      .set({ status: 'FAILED', updatedAt: new Date() })
      .where(and(
        eq(schoolRegistrationBatches.id, batch.id),
        eq(schoolRegistrationBatches.paymentReference, reference),
        eq(schoolRegistrationBatches.status, 'PENDING'),
      ))
    return true
  }

  const transactionRecord = await db.query.transactions.findFirst({
    where: eq(transactions.reference, reference),
  })
  if (!transactionRecord || transactionRecord.status !== 'success' ||
    transactionRecord.currency !== 'NGN' || Number(transactionRecord.amount) !== Number(batch.amount) ||
    calculateSchoolRegistrationTotal(batch.studentCount) !== Number(batch.amount)) return false

  const staleProcessingBefore = new Date(Date.now() - 15 * 60 * 1000)
  const [claim] = await db.update(schoolRegistrationBatches)
    .set({ status: 'PROCESSING', updatedAt: new Date() })
    .where(and(
      eq(schoolRegistrationBatches.id, batch.id),
      eq(schoolRegistrationBatches.paymentReference, reference),
      sql`(${schoolRegistrationBatches.status} = 'PENDING' OR (${schoolRegistrationBatches.status} = 'PROCESSING' AND ${schoolRegistrationBatches.updatedAt} < ${staleProcessingBefore}))`,
    ))
    .returning({ id: schoolRegistrationBatches.id })
  if (!claim) {
    const latest = await db.query.schoolRegistrationBatches.findFirst({ where: eq(schoolRegistrationBatches.id, batch.id) })
    return latest?.status === 'PAID'
  }

  const studentIds = Array.isArray(batch.studentIds)
    ? batch.studentIds.filter((value): value is string => typeof value === 'string')
    : []
  const resetClaim = () => db.update(schoolRegistrationBatches)
    .set({ status: 'PENDING', updatedAt: new Date() })
    .where(and(eq(schoolRegistrationBatches.id, batch.id), eq(schoolRegistrationBatches.status, 'PROCESSING')))
  if (studentIds.length !== batch.studentCount) {
    await resetClaim()
    throw new Error('Registration batch has an invalid student list.')
  }
  const payload = batch.payload as { students?: Array<{ studentId: string; userId: string; email: string; name: string; profileImage?: string; accountIdentifier?: string }> } | null
  const pendingAccounts = Array.isArray(payload?.students) ? payload.students : []
  const schoolRecord = await db.query.school.findFirst({ where: eq(school.id, batch.schoolId) })
  if (!schoolRecord) {
    await resetClaim()
    throw new Error('Registration school could not be found.')
  }
  const secretKey = pendingAccounts.length ? getSupabaseSecretKey() : null
  if (pendingAccounts.length && !secretKey) {
    await resetClaim()
    throw new Error('Student account provisioning is unavailable because Supabase authentication is not configured.')
  }
  const supabaseAdmin = secretKey ? createSupabaseAdminClient(getSupabaseUrl(), secretKey, { auth: { autoRefreshToken: false, persistSession: false } }) : null
  const defaultPassword = process.env.BULK_DEFAULT_PASSWORD || 'default123'
  const authCreatedHere: string[] = []
  const accountsByStudent = new Map(pendingAccounts.map((account) => [account.studentId, account]))

  try {
    if (pendingAccounts.length && pendingAccounts.length !== studentIds.length) throw new Error('Registration batch account payload is incomplete.')
    for (const account of pendingAccounts) {
      const existing = await supabaseAdmin!.auth.admin.getUserById(account.userId)
      if (existing.data.user) {
        if (existing.data.user.app_metadata?.bulk_batch_id !== batch.id) throw new Error(`Student account ${account.email} is already provisioned outside this batch.`)
        continue
      }
      const { data, error } = await supabaseAdmin!.auth.admin.createUser({
        id: account.userId,
        email: account.email,
        password: defaultPassword,
        email_confirm: true,
        user_metadata: { full_name: account.name, avatar_url: account.profileImage, role: 'STUDENT', school_id: batch.schoolId, must_change_password: true },
        app_metadata: { must_change_password: true, bulk_batch_id: batch.id },
      })
      if (error || !data.user?.id) {
        const retryExisting = await supabaseAdmin!.auth.admin.getUserById(account.userId)
        if (retryExisting.data.user?.app_metadata?.bulk_batch_id === batch.id) continue
        throw new Error(error?.message || `Could not create a student account for ${account.email}.`)
      }
      authCreatedHere.push(account.userId)
    }

    await db.transaction(async (tx) => {
      const now = new Date()
      const batchStudents = await tx.query.student.findMany({
        where: and(inArray(student.id, studentIds), eq(student.schoolId, batch.schoolId)),
      })
      if (batchStudents.length !== batch.studentCount) throw new Error('A registration batch student is missing from its school.')

      if (pendingAccounts.length) {
        await tx.insert(userTable).values(pendingAccounts.map((account) => ({
          id: account.userId,
          email: account.email,
          name: account.name,
          image: account.profileImage || null,
          schoolId: batch.schoolId,
          mustChangePassword: true,
          lastIdentityAt: now,
          updatedAt: now,
        }))).onConflictDoNothing()
        const persistedUsers = await tx.query.user.findMany({ where: inArray(userTable.id, pendingAccounts.map(({ userId }) => userId)) })
        if (persistedUsers.length !== pendingAccounts.length || persistedUsers.some((record) => {
          const pending = pendingAccounts.find(({ userId }) => userId === record.id)
          return !pending || record.email.toLowerCase() !== pending.email.toLowerCase()
        })) throw new Error('One or more student account records could not be safely linked to this batch.')
        await tx.insert(userRole).values(pendingAccounts.map((account) => ({ id: randomUUID(), userId: account.userId, role: 'STUDENT' }))).onConflictDoNothing()
        for (const enrolledStudent of batchStudents) {
          const account = accountsByStudent.get(enrolledStudent.id)
          if (!account) throw new Error('A student account payload does not match its enrollment row.')
          const [linked] = await tx.update(student).set({ userId: account.userId, updatedAt: now })
            .where(and(eq(student.id, enrolledStudent.id), eq(student.schoolId, batch.schoolId), sql`(${student.userId} IS NULL OR ${student.userId} = ${account.userId})`))
            .returning({ id: student.id })
          if (!linked) throw new Error(`Student enrollment ${enrolledStudent.id} is already linked to a different account.`)
        }
      }

      for (const enrolledStudent of batchStudents) {
        const studentReference = `${reference}-ST-${enrolledStudent.id}`
        const [paymentRecord] = await tx.insert(payment).values({
          id: randomUUID(), schoolId: batch.schoolId, studentId: enrolledStudent.id, parentId: enrolledStudent.parentId,
          amount: '2161.25', feeType: 'registration', paymentMethod: 'PAYSTACK', transactionReference: studentReference,
          status: 'success', paymentDate: now, paidAt: now,
          description: `Student registration fee for ${formatFullName({ firstName: enrolledStudent.firstName, middleName: enrolledStudent.middleName, lastName: enrolledStudent.lastName })}`,
          createdAt: now, updatedAt: now,
        }).onConflictDoNothing().returning({ id: payment.id })

        if (paymentRecord) {
          await tx.insert(transactionLedger).values({
            id: randomUUID(), schoolId: batch.schoolId, studentId: enrolledStudent.id,
            userId: accountsByStudent.get(enrolledStudent.id)?.userId || enrolledStudent.userId || undefined,
            type: 'REGISTRATION_FEE', direction: 'IN', amount: '2161.25', currency: 'NGN', reference: studentReference,
            gateway: 'PAYSTACK', status: 'SUCCESS',
            description: `Student registration fee for ${formatFullName({ firstName: enrolledStudent.firstName, middleName: enrolledStudent.middleName, lastName: enrolledStudent.lastName })}`,
            confirmationMethod: 'PAYSTACK_AUTO', metadata: { paymentId: paymentRecord.id, batchReference: reference }, createdAt: now, updatedAt: now,
          }).onConflictDoNothing()
        }

        await tx.update(student).set({
          registrationStatus: 'ACTIVE', registrationPaid: true, lastRegistrationFeePaidAt: now,
          registrationDueDate: new Date(now.getTime() + 120 * 24 * 60 * 60 * 1000), updatedAt: now,
        }).where(and(eq(student.id, enrolledStudent.id), eq(student.schoolId, batch.schoolId)))
      }
      await tx.update(schoolRegistrationBatches).set({ status: 'PAID', updatedAt: now })
        .where(and(eq(schoolRegistrationBatches.id, batch.id), eq(schoolRegistrationBatches.status, 'PROCESSING')))
    })
  } catch (error) {
    for (const userId of authCreatedHere) {
      const { error: deleteError } = await supabaseAdmin!.auth.admin.deleteUser(userId)
      if (deleteError) console.error('Could not remove a partially provisioned student identity.', { userId, error: deleteError })
    }
    await db.update(schoolRegistrationBatches)
      .set({ status: 'PENDING', updatedAt: new Date() })
      .where(and(eq(schoolRegistrationBatches.id, batch.id), eq(schoolRegistrationBatches.status, 'PROCESSING')))
    throw error
  }

  if (pendingAccounts.length) {
    const studentParents = await db.query.student.findMany({
      where: inArray(student.id, studentIds),
      columns: { id: true, parentId: true },
    })
    const parentIds = studentParents.map(({ parentId }) => parentId).filter((id): id is string => Boolean(id))
    const parents = parentIds.length ? await db.select({ id: parentTable.id, email: userTable.email, name: userTable.name })
      .from(parentTable)
      .innerJoin(userTable, eq(parentTable.userId, userTable.id))
      .where(and(eq(parentTable.schoolId, batch.schoolId), inArray(parentTable.id, parentIds)))
      : []
    const parentById = new Map(parents.map((record) => [record.id, record]))
    await Promise.allSettled(pendingAccounts.flatMap((account) => {
      const parentId = studentParents.find((record) => record.id === account.studentId)?.parentId
      const parentRecipient = parentId ? parentById.get(parentId) : null
      return [
        sendSchoolAccountEmail({ to: account.email, name: account.name, role: 'STUDENT', schoolName: schoolRecord.name, schoolLogoUrl: schoolRecord.logoUrl, accountIdentifier: account.accountIdentifier, temporaryPassword: defaultPassword }),
        ...(parentRecipient ? [sendSchoolAccountEmail({ to: parentRecipient.email, name: parentRecipient.name || 'Parent or guardian', role: 'STUDENT', schoolName: schoolRecord.name, schoolLogoUrl: schoolRecord.logoUrl, accountIdentifier: account.accountIdentifier })] : []),
      ].map((result) => result.catch((error) => { console.error('Bulk student welcome email could not be delivered.', { email: account.email, error }); return undefined }))
    }))
  }
  return true
}

/**
 * Idempotently processes real-time Paystack webhooks (e.g. charge.success).
 */
export async function processPaystackWebhook(rawBody: string, signature: string | null): Promise<WebhookProcessResult> {
  const validation = validatePaystackWebhook(rawBody, signature)
  if (!validation.success) return validation
  if (!validation.body || !validation.event || !validation.reference) {
    return { success: true, note: validation.note }
  }

  const { body, event, reference } = validation
  const idempotencyKey = `paystack_webhook_v2_${reference}_${event}`
  const eventIdentity = {
    event,
    reference,
    transactionId: body.data?.id ?? null,
    status: body.data?.status ?? null,
    amount: body.data?.amount ?? null,
    fees: body.data?.fees ?? null,
    requestedAmount: body.data?.requested_amount ?? null,
    currency: body.data?.currency?.toUpperCase() ?? null,
  }

  // 1. Check idempotency lock to prevent concurrent double-processing
  const lock = await checkOrAcquireIdempotency(idempotencyKey, 'paystack_webhook', eventIdentity)
  if (lock.payloadMismatch) {
    return { success: false, error: 'Webhook event data conflicts with a previously received event.' }
  }
  if (lock.isDuplicate) {
    if (lock.status === 'COMPLETED') {
      return { success: true, reference, note: 'Event already processed' }
    }
    throw new Error('Webhook event is already being processed.')
  }

  const recordEvent = async (status: string) => {
    await db.insert(paymentWebhookLogs).values({
      id: randomUUID(), reference, eventType: event, payload: body, status, createdAt: new Date(),
    }).onConflictDoNothing()
  }

  try {
    const existingLog = await db.query.paymentWebhookLogs.findFirst({
      where: and(eq(paymentWebhookLogs.reference, reference), eq(paymentWebhookLogs.eventType, event))
    })
    if (existingLog) {
      await completeIdempotencyKey(idempotencyKey, { success: true, note: 'Event already processed' })
      return { success: true, reference, note: 'Event already processed' }
    }

    const isSuccess = event === 'charge.success' && body.data?.status === 'success'
    const isFailed = event === 'charge.failed' && body.data?.status === 'failed'
    const amountKobo = body.data?.amount
    const currency = body.data?.currency

    const walletFunding = await db.query.walletTransaction.findFirst({
      where: and(
        eq(walletTransaction.reference, reference),
        eq(walletTransaction.type, 'WALLET_FUNDING'),
      ),
    })
    if (walletFunding) {
      if (isSuccess) {
        const feeBreakdown = matchesPaystackWalletFunding(
          amountKobo,
          body.data?.fees,
          Number(walletFunding.amount),
          body.data?.requested_amount,
        )
        if (currency !== 'NGN' || !feeBreakdown.matches) {
          await recordEvent('REJECTED_AMOUNT')
          await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
          return { success: true, event, reference, note: 'Wallet funding amount or currency mismatch; balance was not credited' }
        }
        await db.transaction(async (tx) => {
          await tx.execute(sql`SELECT id FROM public.wallet_account WHERE id = ${walletFunding.walletId} FOR UPDATE`)
          const [credited] = await tx.update(walletTransaction)
            .set({
              status: 'SUCCESS',
              paystackFees: feeBreakdown.feesNaira.toFixed(2),
              amountCharged: feeBreakdown.amountChargedNaira.toFixed(2),
              amountRequested: Number(walletFunding.amount).toFixed(2),
              metadata: {
                ...(walletFunding.metadata as Record<string, unknown> | null || {}),
                paystackTransactionId: body.data?.id?.toString() || null,
                verifiedAt: new Date().toISOString(),
              },
              updatedAt: new Date(),
            })
            .where(and(
              eq(walletTransaction.id, walletFunding.id),
              eq(walletTransaction.status, 'PENDING'),
            ))
            .returning({ id: walletTransaction.id })
          if (credited) {
            await tx.update(walletAccount)
              .set({
                balance: sql`${walletAccount.balance} + ${walletFunding.amount}`,
                updatedAt: new Date(),
              })
              .where(eq(walletAccount.id, walletFunding.walletId))
          }
        })
      } else if (isFailed) {
        await db.update(walletTransaction)
          .set({ status: 'FAILED', updatedAt: new Date() })
          .where(and(
            eq(walletTransaction.id, walletFunding.id),
            eq(walletTransaction.status, 'PENDING'),
          ))
      } else {
        await recordEvent('IGNORED')
        await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
        return { success: true, event, reference, note: 'Wallet funding event ignored' }
      }

      await recordEvent('PROCESSED')
      await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
      return { success: true, event, reference, note: 'Wallet funding transaction updated' }
    }

    const walletPayout = await db.query.walletTransaction.findFirst({
      where: and(
        eq(walletTransaction.reference, reference),
        sql`${walletTransaction.type} IN ('WITHDRAWAL', 'PRIZE_WITHDRAWAL')`,
      ),
    })
    if (walletPayout && ['transfer.success', 'transfer.failed', 'transfer.reversed'].includes(event)) {
      if (currency !== 'NGN' || !paystackAmountMatches(amountKobo, Number(walletPayout.payoutAmount))) {
        await recordEvent('REJECTED_AMOUNT')
        await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
        return { success: true, event, reference, note: 'Wallet payout amount or currency mismatch; transaction was not changed' }
      }

      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM public.wallet_account WHERE id = ${walletPayout.walletId} FOR UPDATE`)
        const terminalStatus = event === 'transfer.success' ? 'SUCCESS' : event === 'transfer.reversed' ? 'REVERSED' : 'FAILED'
        const [updated] = await tx.update(walletTransaction)
          .set({ status: terminalStatus, updatedAt: new Date() })
          .where(and(
            eq(walletTransaction.id, walletPayout.id),
            inArray(walletTransaction.status, event === 'transfer.reversed' ? ['PENDING', 'SUCCESS'] : ['PENDING']),
          ))
          .returning({ id: walletTransaction.id })

        if (updated && (event === 'transfer.failed' || event === 'transfer.reversed')) {
          const refund = Math.abs(Number(walletPayout.amount)) + Number(walletPayout.platformFee)
          await tx.update(walletAccount)
            .set({
              balance: sql`${walletAccount.balance} + ${refund.toFixed(2)}`,
              updatedAt: new Date(),
            })
            .where(eq(walletAccount.id, walletPayout.walletId))
        }
      })
      await recordEvent('PROCESSED')
      await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
      return { success: true, event, reference, note: 'Wallet payout status updated' }
    }

    if (!isSuccess && !isFailed) {
      await recordEvent('IGNORED')
      await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
      return { success: true, event, reference, note: 'Unsupported payment notification ignored' }
    }

    const [learnAiPurchase] = await sqlClient`
      select amount_kobo from public.learn_ai_purchases where reference = ${reference} limit 1
    `
    if (learnAiPurchase) {
      if (isSuccess) {
        if (typeof amountKobo !== 'number' || amountKobo !== Number(learnAiPurchase.amount_kobo) || currency !== 'NGN') {
          await recordEvent('REJECTED_AMOUNT')
          await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
          return { success: true, event, reference, note: 'Payment amount or currency mismatch; purchase was not fulfilled' }
        }
        const completed = await completeLearnAiPurchase(reference, amountKobo)
        if (!completed) {
          await recordEvent('REJECTED_PURCHASE_STATE')
          await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
          return { success: true, event, reference, note: 'Purchase was not pending and was not fulfilled' }
        }
      } else if (isFailed) {
        await sqlClient`
          update public.learn_ai_purchases set status = 'failed'
          where reference = ${reference} and status = 'pending'
        `
      }
      await recordEvent('PROCESSED')
      await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
      return { success: true, event, reference, note: 'Learn AI token purchase updated' }
    }

    // 1. School Registration Payment Check
    const appRecord = await db.query.schoolRegistrationApplication.findFirst({ where: eq(schoolRegistrationApplication.paymentReference, reference) })
    const schRecord = await db.query.school.findFirst({ where: eq(school.paymentReference, reference) })

    if (appRecord || schRecord) {
      if (isSuccess) {
        if (currency !== 'NGN' || !paystackAmountMatches(amountKobo, 30161.25)) {
          await recordEvent('REJECTED_AMOUNT')
          await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
          return { success: true, event, reference, note: 'Payment amount or currency mismatch; school was not activated' }
        }
        if (appRecord) {
          await db.update(schoolRegistrationApplication)
            .set({ paymentStatus: 'SUCCESS', updatedAt: new Date() })
            .where(and(eq(schoolRegistrationApplication.id, appRecord.id), eq(schoolRegistrationApplication.paymentStatus, 'PENDING')))
        }
        if (schRecord) {
          await activateInitialSchoolSubscription(schRecord.id)
        }
        const registrationSchoolId = schRecord?.id || appRecord?.schoolId
        if (registrationSchoolId) {
          await syncSchoolRegistrationLedger(registrationSchoolId, reference, 'SUCCESS')
        }
      } else if (isFailed) {
        if (appRecord) {
          await db.update(schoolRegistrationApplication)
            .set({ paymentStatus: 'FAILED', updatedAt: new Date() })
            .where(and(eq(schoolRegistrationApplication.id, appRecord.id), eq(schoolRegistrationApplication.paymentStatus, 'PENDING')))
        }
        if (schRecord) {
          await db.update(school).set({ paymentStatus: 'FAILED', updatedAt: new Date() }).where(and(eq(school.id, schRecord.id), eq(school.paymentStatus, 'PENDING')))
        }
        const registrationSchoolId = schRecord?.id || appRecord?.schoolId
        if (registrationSchoolId) {
          await syncSchoolRegistrationLedger(registrationSchoolId, reference, 'FAILED')
        }
      }
      await recordEvent('PROCESSED')
      await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
      return { success: true, event, reference, note: 'School application payment status updated' }
    }

    // 2. Transactions Table Check
    const trxRecord = await db.query.transactions.findFirst({ where: eq(transactions.reference, reference) })
    if (trxRecord) {
      if (isSuccess) {
        if (currency !== 'NGN' || !paystackAmountMatches(amountKobo, Number(trxRecord.amount))) {
          await recordEvent('REJECTED_AMOUNT')
          await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
          return { success: true, event, reference, note: 'Payment amount or currency mismatch; transaction was not fulfilled' }
        }
        if (trxRecord.status === 'failed') {
          await recordEvent('REJECTED_PURCHASE_STATE')
          await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
          return { success: true, event, reference, note: 'Failed transactions cannot be marked successful' }
        }
        if (trxRecord.status === 'pending') {
          await db.update(transactions)
            .set({ status: 'success', updatedAt: new Date() })
            .where(and(eq(transactions.id, trxRecord.id), eq(transactions.status, 'pending')))
        }
        const transactionMetadata = trxRecord.metadata as Record<string, unknown> | null
        if (typeof transactionMetadata?.paymentType === 'string' && transactionMetadata.paymentType.startsWith('ADULT_EDUCATION_')) {
          const adultEducation = await import('@/app/actions/adult-education')
          await adultEducation.fulfillAdultEducationPayment(reference, trxRecord.amount, transactionMetadata)
        }
        if (transactionMetadata?.paymentType === 'SCHOOL_REGISTRATION_RENEWAL') {
          const completedRenewal = await completeSchoolRenewalTransaction(reference)
          if (!completedRenewal.success) {
            await recordEvent('REJECTED_RENEWAL_STATE')
            await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
            return { success: true, event, reference, note: 'School renewal was not fulfilled' }
          }
        }
        if (transactionMetadata?.paymentType === 'SCHOOL_BULK_REGISTRATION') {
          const completedBatch = await completeSchoolRegistrationBatch(reference, 'SUCCESS')
          if (!completedBatch) {
            await recordEvent('REJECTED_BULK_REGISTRATION_STATE')
            await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
            return { success: true, event, reference, note: 'Student registration batch was not fulfilled' }
          }
        }
      } else if (isFailed) {
        await db.update(transactions).set({ status: 'failed', updatedAt: new Date() }).where(and(eq(transactions.id, trxRecord.id), eq(transactions.status, 'pending')))
        const transactionMetadata = trxRecord.metadata as Record<string, unknown> | null
        if (transactionMetadata?.paymentType === 'SCHOOL_BULK_REGISTRATION') {
          await completeSchoolRegistrationBatch(reference, 'FAILED')
        }
      }
      await recordEvent('PROCESSED')
      await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
      return { success: true, event, reference, note: 'Transaction status updated' }
    }

    // 3. Student Payment Table Check
    const paymentRecord = await db.query.payment.findFirst({ where: eq(payment.transactionReference, reference) })
    if (paymentRecord) {
      if (isSuccess) {
        if (currency !== 'NGN' || !paystackAmountMatches(amountKobo, Number(paymentRecord.amount))) {
          await recordEvent('REJECTED_AMOUNT')
          await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
          return { success: true, event, reference, note: 'Payment amount or currency mismatch; payment was not fulfilled' }
        }
        await markPaymentSuccessful(paymentRecord.id, body.data?.id?.toString() || reference)
      } else if (isFailed) {
        await markPaymentFailed(paymentRecord.id)
      }
      await recordEvent('PROCESSED')
      await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
      return { success: true, event, reference, note: 'Student payment status updated' }
    }

    await recordEvent('IGNORED_UNMATCHED')
    await completeIdempotencyKey(idempotencyKey, { success: true, event, reference })
    return { success: true, event, reference, note: 'No matching transaction record found' }
  } catch (err: unknown) {
    await failIdempotencyKey(idempotencyKey)
    throw err
  }
}

export async function markPaymentSuccessful(paymentId: string, paystackRef?: string) {
  const updatedPayment = await db.transaction(async (tx) => {
    const existingPayment = await tx.query.payment.findFirst({
      where: eq(payment.id, paymentId),
    })
    if (!existingPayment) return null

    const now = new Date()
    const updated = await tx.update(payment)
      .set({
        status: 'success',
        paystackReference: paystackRef || existingPayment.paystackReference || undefined,
        paidAt: existingPayment.paidAt || now,
        paymentDate: existingPayment.paymentDate || now,
        updatedAt: now,
      })
      .where(and(eq(payment.id, paymentId), eq(payment.status, 'pending')))
      .returning()

    // The pending-to-success transition and the registration activation commit together.
    if (
      updated.length > 0 &&
      (updated[0].feeType === 'registration' || updated[0].feeType === 'STUDENT_4MONTH_REGISTRATION')
    ) {
      await tx.update(student)
        .set({
          registrationStatus: 'ACTIVE',
          registrationPaid: true,
          lastRegistrationFeePaidAt: now,
          registrationDueDate: new Date(now.getTime() + 120 * 24 * 60 * 60 * 1000),
          updatedAt: now,
        })
        .where(eq(student.id, updated[0].studentId))
      const learner = await tx.query.student.findFirst({
        where: eq(student.id, updated[0].studentId),
        columns: { userId: true },
      })
      if (learner?.userId) {
        await completeMemberReferralInTransaction(tx, learner.userId)
      }
    }

    if (updated.length > 0) {
      const current = updated[0]
      if (current.schoolId && current.transactionReference) {
        const ledgerUpdate = await tx.update(transactionLedger)
          .set({ status: 'SUCCESS', updatedAt: now })
          .where(eq(transactionLedger.reference, current.transactionReference))
          .returning({ id: transactionLedger.id })
        if (!ledgerUpdate.length) {
          await tx.insert(transactionLedger).values({
            id: randomUUID(),
            schoolId: current.schoolId,
            studentId: current.studentId,
            type: current.feeType?.toLowerCase().includes('registration') ? 'REGISTRATION_FEE' : 'FEE_PAYMENT',
            direction: 'IN',
            amount: current.amount,
            currency: 'NGN',
            reference: current.transactionReference,
            gateway: current.paymentMethod.toUpperCase() === 'PAYSTACK' ? 'PAYSTACK' : 'SCHOOL_ACCOUNT',
            status: 'SUCCESS',
            description: current.description,
            confirmationMethod: current.paymentMethod.toUpperCase() === 'PAYSTACK' ? 'PAYSTACK_AUTO' : 'SCHOOL_ACCOUNT',
            metadata: { paymentId: current.id, feeType: current.feeType },
            createdAt: current.paidAt || now,
            updatedAt: now,
          }).onConflictDoNothing()
        }
      }

        const linkedInstallment = await tx.query.paymentInstallment.findFirst({
          where: eq(paymentInstallment.paymentId, paymentId),
        })
        if (linkedInstallment) {
          if (linkedInstallment.status !== 'paid') {
            await tx.update(paymentInstallment)
              .set({ paidAmount: linkedInstallment.amount, status: 'paid', paidAt: now })
              .where(and(
                eq(paymentInstallment.id, linkedInstallment.id),
                eq(paymentInstallment.paymentId, paymentId),
              ))
          }
        } else if (updated[0].schoolId && updated[0].termId && updated[0].feeType) {
          const scheduledInstallments = await tx.query.paymentInstallment.findMany({
            where: and(
              eq(paymentInstallment.studentId, updated[0].studentId),
              eq(paymentInstallment.schoolId, updated[0].schoolId),
              eq(paymentInstallment.termId, updated[0].termId),
              eq(paymentInstallment.feeType, updated[0].feeType),
              inArray(paymentInstallment.status, ['pending', 'partial', 'overdue']),
            ),
            orderBy: (record, { asc }) => [asc(record.dueDate), asc(record.installmentNumber)],
          })
          const netPaymentAmount = Math.max(
            0,
            Number(updated[0].amount) - (updated[0].paymentMethod.toUpperCase() === 'PAYSTACK' ? 161.25 : 0),
          )
          const allocation = allocatePaymentAcrossInstallments(scheduledInstallments, netPaymentAmount)
          for (const installmentUpdate of allocation.updates) {
            await tx.update(paymentInstallment)
              .set({
                paidAmount: installmentUpdate.paidAmount,
                status: installmentUpdate.status,
                paidAt: installmentUpdate.isPaid ? now : null,
              })
              .where(eq(paymentInstallment.id, installmentUpdate.id))
          }
        }
    }

    return updated[0] || null
  })
  if (updatedPayment) await notifyPaymentConfirmed(updatedPayment.id)
  return updatedPayment
}

export async function markPaymentFailed(paymentId: string) {
  const now = new Date()
  const updatedPayment = await db.transaction(async (tx) => {
    const updated = await tx.update(payment)
        .set({ status: 'failed', updatedAt: now })
        .where(and(eq(payment.id, paymentId), eq(payment.status, 'pending')))
        .returning()
    if (updated.length) {
        if (updated[0].transactionReference) {
          await tx.update(transactionLedger)
            .set({ status: 'FAILED', updatedAt: now })
            .where(eq(transactionLedger.reference, updated[0].transactionReference))
        }
        const linkedInstallment = await tx.query.paymentInstallment.findFirst({
          where: eq(paymentInstallment.paymentId, paymentId),
        })
        if (linkedInstallment && linkedInstallment.status !== 'paid') {
          await tx.update(paymentInstallment)
            .set({ status: Number(linkedInstallment.paidAmount || 0) > 0 ? 'partial' : 'pending' })
            .where(and(
              eq(paymentInstallment.id, linkedInstallment.id),
              eq(paymentInstallment.paymentId, paymentId),
            ))
        }
    }
    return updated[0] || null
  })
  if (updatedPayment) await notifyPaymentStatus(updatedPayment.id, 'failed')
  return updatedPayment
}

export async function reconcilePayment(paymentId: string, adminUserId: string) {
  const now = new Date()
  const existing = await db.query.payment.findFirst({ where: eq(payment.id, paymentId) })
  if (!existing) return null
  if (existing.paymentMethod.toUpperCase() === 'PAYSTACK') {
    throw new Error('Gateway payments must be reconciled against the provider before being marked successful.')
  }
  if (existing.status !== 'pending') throw new Error('Only pending manual payments can be reconciled.')
  const updated = await db.update(payment)
    .set({
      reconciliationStatus: 'RECONCILED',
      reconciledBy: adminUserId,
      reconciledAt: now,
      status: 'success',
      paidAt: now,
      updatedAt: now,
    })
    .where(and(eq(payment.id, paymentId), eq(payment.status, 'pending')))
    .returning()

  if (updated.length > 0 && updated[0].feeType === 'registration') {
    await db.update(student)
      .set({ registrationStatus: 'ACTIVE', updatedAt: now })
      .where(eq(student.id, updated[0].studentId))
  }

  return updated[0] || null
}
