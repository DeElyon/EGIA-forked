import { and, eq, isNull } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { isSuperAdminEmail, isSuperAdminUser } from '@/lib/auth/super-admin'
import { db } from '@/lib/db'
import { schoolAdminRoles, schoolRegistrationBatches, user as userTable } from '@/lib/db/schema'

type StudentCredential = {
  email: string
  name: string
  accountIdentifier?: string
}

function csvCell(value: string) {
  const safe = /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value
  return `"${safe.replaceAll('"', '""')}"`
}

export async function GET(_request: Request, context: { params: Promise<{ reference: string }> }) {
  const { reference } = await context.params
  if (!/^EL-BULK-REG-[A-Z0-9]{32}$/.test(reference)) {
    return NextResponse.json({ error: 'A valid bulk-enrollment reference is required.' }, { status: 400 })
  }

  const session = await auth.getSession()
  if (!session?.user) return NextResponse.json({ error: 'Sign in to download enrollment credentials.' }, { status: 401 })

  const batch = await db.query.schoolRegistrationBatches.findFirst({
    where: eq(schoolRegistrationBatches.paymentReference, reference),
    columns: { id: true, schoolId: true, status: true, payload: true },
  })
  if (!batch) return NextResponse.json({ error: 'Bulk-enrollment batch was not found.' }, { status: 404 })

  const role = session.user.role.toUpperCase()
  const isSuperAdmin = await isSuperAdminUser(session.user.id) || await isSuperAdminEmail(session.user.email)
  if (!isSuperAdmin) {
    if (role !== 'SCHOOL_ADMIN' && role !== 'ADMIN') {
      return NextResponse.json({ error: 'School administrator access is required.' }, { status: 403 })
    }
    const [profile, adminRole] = await Promise.all([
      db.query.user.findFirst({ where: eq(userTable.id, session.user.id), columns: { schoolId: true } }),
      db.query.schoolAdminRoles.findFirst({
        where: and(eq(schoolAdminRoles.userId, session.user.id), eq(schoolAdminRoles.isActive, true)),
        columns: { schoolId: true },
      }),
    ])
    const schoolId = adminRole?.schoolId || profile?.schoolId || session.user.schoolId
    if (!schoolId || schoolId !== batch.schoolId) {
      return NextResponse.json({ error: 'This enrollment batch is outside your school.' }, { status: 404 })
    }
  }

  if (batch.status !== 'PAID') {
    return NextResponse.json({ error: 'Credentials are available after Paystack confirms enrollment payment.' }, { status: 409 })
  }

  const payload = batch.payload as { students?: StudentCredential[] } | null
  const students = Array.isArray(payload?.students) ? payload.students : []
  if (students.length === 0 || students.some((student) => !student.email || !student.name)) {
    return NextResponse.json({ error: 'The batch does not contain a complete credential list.' }, { status: 409 })
  }

  const [claimed] = await db.update(schoolRegistrationBatches)
    .set({ credentialsDownloadedAt: new Date(), updatedAt: new Date() })
    .where(and(
      eq(schoolRegistrationBatches.id, batch.id),
      eq(schoolRegistrationBatches.status, 'PAID'),
      isNull(schoolRegistrationBatches.credentialsDownloadedAt),
    ))
    .returning({ id: schoolRegistrationBatches.id })
  if (!claimed) {
    return NextResponse.json({ error: 'The one-time credentials download has already been used.' }, { status: 410 })
  }

  const defaultPassword = process.env.BULK_DEFAULT_PASSWORD || 'default123'
  const rows = [
    ['Name', 'Email', 'Temporary password', 'Admission number'],
    ...students.map((student) => [
      student.name,
      student.email,
      defaultPassword,
      student.accountIdentifier || '',
    ]),
  ]
  const csv = `\uFEFF${rows.map((row) => row.map((cell) => csvCell(cell)).join(',')).join('\r\n')}`
  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${reference.toLowerCase()}-credentials.csv"`,
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
