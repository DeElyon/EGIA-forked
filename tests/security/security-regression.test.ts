import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { checkQuota, DEFAULT_RESOURCE_LIMITS } from '../../lib/limits'
import { verifyDocumentAccessAuthorization } from '../../lib/storage-media'
import { rateLimit } from '../../lib/rate-limit'
import { getRedirectUrlForIdentity } from '../../lib/auth/redirectMap'
import { canSchoolAdminAccess } from '../../lib/auth/school-admin-permissions'
import { getCbtFeeClearance } from '../../lib/fees/cbt-clearance'
import { generateExamAccessCode, isValidExamAccessCode } from '../../lib/assessments/access-code'
import {
  canLinkWard,
  isAllowedInvitationRole,
  isSafeUploadUrl,
  isValidEmail,
  normalizeAdminLevel,
  normalizeEmail,
  portalRoleMatches,
  validateRegistrationPassword,
} from '../../lib/auth/portal-role-policy'
import { billPurchaseSchema } from '../../lib/vtu/products'

test('Multi-tenant storage document access prevents cross-school leaking', () => {
  // A teacher from school A requesting a document owned by school B must be denied
  const crossTenantAllowed = verifyDocumentAccessAuthorization({
    documentSchoolId: 'school-b',
    userSchoolId: 'school-a',
    userRole: 'TEACHER',
  })
  assert.equal(crossTenantAllowed, false)

  // Within the same school, teacher is allowed
  const sameSchoolAllowed = verifyDocumentAccessAuthorization({
    documentSchoolId: 'school-a',
    userSchoolId: 'school-a',
    userRole: 'TEACHER',
  })
  assert.equal(sameSchoolAllowed, true)

  // SUPER_ADMIN can access documents across schools
  const superAdminAllowed = verifyDocumentAccessAuthorization({
    documentSchoolId: 'school-b',
    userSchoolId: null,
    userRole: 'SUPER_ADMIN',
  })
  assert.equal(superAdminAllowed, true)
})

test('Rate limiting enforces abuse protection on sensitive endpoints', () => {
  const ip = '198.51.100.42'
  const prefix = `test-otp-${Date.now()}`
  const maxAttempts = 3
  const windowSeconds = 60

  // 3 attempts are allowed
  const res1 = rateLimit(`${prefix}:${ip}`, maxAttempts, windowSeconds)
  assert.equal(res1.allowed, true)

  const res2 = rateLimit(`${prefix}:${ip}`, maxAttempts, windowSeconds)
  assert.equal(res2.allowed, true)

  const res3 = rateLimit(`${prefix}:${ip}`, maxAttempts, windowSeconds)
  assert.equal(res3.allowed, true)

  // 4th attempt is rate-limited
  const res4 = rateLimit(`${prefix}:${ip}`, maxAttempts, windowSeconds)
  assert.equal(res4.allowed, false)
})

test('Tenant resource quotas prevent runaway student and export allocations', async () => {
  // Quota validation with default limits
  const quotaCheck = await checkQuota(undefined, 'maxStudents', 2000, 1)
  assert.equal(quotaCheck.allowed, false)
  assert.equal(quotaCheck.limit, DEFAULT_RESOURCE_LIMITS.maxStudents)

  const underQuota = await checkQuota(undefined, 'maxStudents', 500, 1)
  assert.equal(underQuota.allowed, true)
  assert.equal(underQuota.remaining, 1500)
})

test('Role-based navigation redirect prevents unauthorized dashboard routing', () => {
  assert.equal(getRedirectUrlForIdentity({ role: 'SUPER_ADMIN' }), '/dashboard/super-admin/overview')
  assert.equal(getRedirectUrlForIdentity({ role: 'SCHOOL_ADMIN' }), '/dashboard/admin')
  assert.equal(getRedirectUrlForIdentity({ role: 'TEACHER' }), '/dashboard/teacher')
  assert.equal(getRedirectUrlForIdentity({ role: 'PARENT' }), '/dashboard/parent')
  assert.equal(getRedirectUrlForIdentity({ role: 'STUDENT' }), '/dashboard/student')
})

test('School admin levels isolate financial and promotion permissions', () => {
  assert.equal(canSchoolAdminAccess('PRIMARY_ADMIN', 'read', 'payment'), true)
  assert.equal(canSchoolAdminAccess('VICE_PRINCIPAL_ACADEMICS', 'read', 'payment'), false)
  assert.equal(canSchoolAdminAccess('VICE_PRINCIPAL_ADMIN', 'read', 'transaction'), false)
  assert.equal(canSchoolAdminAccess('HOD_SCIENCE', 'read', 'teacher'), true)
  assert.equal(canSchoolAdminAccess('HOD_SCIENCE', 'publish', 'student'), false)
  assert.equal(canSchoolAdminAccess('HOD_SCIENCE', 'update', 'student', 'expulsion'), false)
  assert.equal(canSchoolAdminAccess('HOD_SCIENCE', 'update', 'teacher', 'teacher promotion'), false)
  assert.equal(canSchoolAdminAccess('HOD_SCIENCE', 'create', 'payment'), false)
})

test('CBT fee clearance requires 75% of active class fees and excludes pending payments', () => {
  const feeSchedule = [
    { feeType: 'tuition', department: null, amount: '1000' },
    { feeType: 'lab', department: 'SCIENCE', amount: '500' },
    { feeType: 'lab', department: null, amount: '250' },
  ]
  const belowThreshold = getCbtFeeClearance(
    feeSchedule,
    [
      { feeType: 'tuition', amount: '1000', status: 'success' },
      { feeType: 'lab', amount: '200', status: 'pending' },
    ],
    'SCIENCE',
  )
  assert.equal(belowThreshold.totalDue, 1500)
  assert.equal(belowThreshold.totalPaid, 1000)
  assert.equal(belowThreshold.eligible, false)

  const atThreshold = getCbtFeeClearance(
    feeSchedule,
    [
      { feeType: 'tuition', amount: '1000', status: 'success' },
      { feeType: 'lab', amount: '125', status: 'approved' },
    ],
    'SCIENCE',
  )
  assert.equal(atThreshold.eligible, true)
})

test('Exam CBT access codes are exactly six alphanumeric characters', () => {
  const generated = generateExamAccessCode()
  assert.match(generated, /^[A-Z0-9]{6}$/)
  assert.equal(isValidExamAccessCode('a1B2c3'), true)
  assert.equal(isValidExamAccessCode('12345'), false)
  assert.equal(isValidExamAccessCode('1234567'), false)
  assert.equal(isValidExamAccessCode('ABC-12'), false)
})

test('Portal role selection only accepts roles stored by the database', () => {
  assert.equal(portalRoleMatches('SCHOOL_ADMIN', 'ADMIN'), true)
  assert.equal(portalRoleMatches('TEACHER', 'TEACHER'), true)
  assert.equal(portalRoleMatches('ADMIN', 'TEACHER'), false)
  assert.equal(portalRoleMatches('SUPER_ADMIN', 'TEACHER'), false)
  assert.equal(portalRoleMatches('', 'TEACHER'), false)
  assert.equal(isAllowedInvitationRole('TEACHER'), true)
  assert.equal(isAllowedInvitationRole('PARENT'), true)
  assert.equal(isAllowedInvitationRole('ADMIN'), false)
  assert.equal(isAllowedInvitationRole('SUPER_ADMIN'), false)
  assert.equal(normalizeAdminLevel('hod_science'), 'HOD_SCIENCE')
  assert.equal(normalizeAdminLevel('drop table'), 'PRIMARY_ADMIN')
})

test('Ward linking stays inside the acting school and cannot steal a child', () => {
  assert.equal(canLinkWard({ wardSchoolId: 'school-a', actorSchoolId: 'school-a', wardParentId: null }), true)
  assert.equal(canLinkWard({ wardSchoolId: 'school-b', actorSchoolId: 'school-a', wardParentId: null }), false)
  assert.equal(canLinkWard({ wardSchoolId: 'school-a', actorSchoolId: 'school-a', wardParentId: 'parent-1' }), false)
  assert.equal(canLinkWard({ wardSchoolId: null, actorSchoolId: 'school-a', wardParentId: null }), false)
  assert.equal(canLinkWard({ wardSchoolId: 'school-a', actorSchoolId: null, wardParentId: null }), false)
})

test('Registration credentials and upload URLs fail closed on unsafe input', () => {
  assert.equal(normalizeEmail('  Admin@Example.COM '), 'admin@example.com')
  assert.equal(isValidEmail('not-an-email'), false)
  assert.equal(validateRegistrationPassword('short'), 'Password must be at least 8 characters long.')
  assert.equal(validateRegistrationPassword('a'.repeat(129)), 'Password must be 128 characters or fewer.')
  assert.equal(validateRegistrationPassword('valid-password'), null)

  assert.equal(isSafeUploadUrl('https://project.supabase.co/storage/v1/object/proof.pdf', ['project.supabase.co']), true)
  assert.equal(isSafeUploadUrl('http://project.supabase.co/proof.pdf', ['project.supabase.co']), false)
  assert.equal(isSafeUploadUrl('javascript:alert(1)'), false)
  assert.equal(isSafeUploadUrl('https://user:pass@project.supabase.co/proof.pdf'), false)
  assert.equal(isSafeUploadUrl('https://evil.example/proof.pdf', ['project.supabase.co']), false)
})

test('Bill purchase payloads reject unsafe identifiers and amounts', () => {
  assert.equal(billPurchaseSchema.safeParse({ service: 'DATA', planId: '123', phone: '08012345678' }).success, true)
  assert.equal(billPurchaseSchema.safeParse({ service: 'DATA', planId: ' ', phone: '08012345678' }).success, false)
  assert.equal(billPurchaseSchema.safeParse({ service: 'AIRTIME', networkId: '1', amount: 49, phone: '08012345678' }).success, false)
  assert.equal(billPurchaseSchema.safeParse({ service: 'AIRTIME', networkId: '1', amount: 50, phone: '08012345678' }).success, true)
  assert.equal(billPurchaseSchema.safeParse({ service: 'ELECTRICITY', providerId: '1', meterNumber: '12', meterType: 'PREPAID', amount: 500 }).success, false)
  assert.equal(billPurchaseSchema.safeParse({ service: 'EXAM_PIN', boardId: 'waec', quantity: 21 }).success, false)
  assert.equal(billPurchaseSchema.safeParse({ service: 'DATA', planId: '123', phone: '08012345678', extra: true }).success, false)
})

test('Sign-in and registration code never reset passwords or trust client roles', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const signin = readFileSync(`${root}app/auth/signin/actions.ts`, 'utf8')
  const authServer = readFileSync(`${root}app/actions/auth-server.ts`, 'utf8')

  // The removed backdoors must not return.
  assert.equal(/updateUserById\([^)]*password:/.test(signin.replace(/\n/g, ' ')), false)
  assert.equal(/findAuthUserByEmail/.test(signin), false)
  assert.equal(/updateUserById\(existingAuthUser\.id/.test(authServer), false)
  assert.equal(/user_metadata\?\.role/.test(signin), false)
  assert.equal(/role:\s*targetRoleName/.test(authServer), false)
})
