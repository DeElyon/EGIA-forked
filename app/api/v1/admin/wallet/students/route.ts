import { desc, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { school, student } from '@/lib/db/schema'
import { getWalletContext } from '@/lib/wallet/server'

export async function GET() {
  try {
    const context = await getWalletContext()
    if (context.role !== 'SUPER_ADMIN') return NextResponse.json({ error: 'Only a Super Admin can access this list.' }, { status: 403 })
    const students = await db.select({
      id: student.id,
      firstName: student.firstName,
      lastName: student.lastName,
      className: student.class,
      schoolId: student.schoolId,
      schoolName: school.name,
    }).from(student)
      .leftJoin(school, eq(school.id, student.schoolId))
      .orderBy(desc(student.createdAt))
      .limit(500)
    return NextResponse.json({ students })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in as a Super Admin.' }, { status: 401 })
    console.error('Super Admin wallet student list failed.', error)
    return NextResponse.json({ error: 'Student list could not be loaded.' }, { status: 500 })
  }
}
