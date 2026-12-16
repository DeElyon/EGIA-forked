import { and, eq } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { feeStructure, parent, student } from '@/lib/db/schema'
import { getWalletContext } from '@/lib/wallet/server'

type AvailableFee = { studentId: string; studentName: string; feeType: string; amount: string }

export async function GET() {
  try {
    const context = await getWalletContext()
    if (context.role !== 'PARENT') return NextResponse.json({ error: 'Parent access is required.' }, { status: 403 })
    const profile = await db.query.parent.findFirst({
      where: eq(parent.userId, context.userId),
      columns: { id: true },
    })
    if (!profile) return NextResponse.json({ fees: [] })

    const children = await db.query.student.findMany({
      where: and(eq(student.parentId, profile.id), eq(student.schoolId, context.schoolId!)),
      columns: { id: true, firstName: true, lastName: true, class: true, department: true, schoolId: true },
    })
    const fees: AvailableFee[] = []
    for (const child of children) {
      if (!child.schoolId) continue
      const schedules = await db.query.feeStructure.findMany({
        where: and(
          eq(feeStructure.schoolId, child.schoolId),
          eq(feeStructure.class, child.class),
          eq(feeStructure.isActive, true),
        ),
      })
      const matching = schedules.filter((fee) => fee.department === child.department)
      const available = matching.length ? matching : schedules.filter((fee) => !fee.department)
      fees.push(...available.map((fee) => ({
        studentId: child.id,
        studentName: `${child.firstName} ${child.lastName}`,
        feeType: fee.feeType,
        amount: fee.amount,
      })))
    }
    return NextResponse.json({ fees })
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') return NextResponse.json({ error: 'Sign in to view linked school fees.' }, { status: 401 })
    console.error('Parent wallet fee list failed.', error)
    return NextResponse.json({ error: 'School fees could not be loaded.' }, { status: 500 })
  }
}
