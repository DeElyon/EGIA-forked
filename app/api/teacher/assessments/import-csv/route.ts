import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { parseCSV } from '@/lib/csv-parser'
import { db } from '@/lib/db'
import { assessmentQuestion, assessment, teacher, term, subject, teacherOnSubject, class_ } from '@/lib/db/schema'
import { and, eq } from 'drizzle-orm'
import { randomUUID } from 'crypto'
import { safeErrorMessage } from '@/lib/user-facing-error'

export async function POST(req: Request) {
  const session = await auth.getSession()
  if (!session?.user || session.user.role !== 'TEACHER') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const formData = await req.formData()
    const file = formData.get('file')
    let assessmentId = formData.get('assessmentId') as string
    const title = formData.get('title') as string || 'CSV Imported Assessment'
    const type = formData.get('type') as string || 'ASSESSMENT_CBT'
    const subjectId = formData.get('subjectId') as string
    const duration = parseInt((formData.get('duration') as string) || '60', 10)

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No CSV file uploaded' }, { status: 400 })
    }
    if (file.size === 0 || file.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'CSV file must be between 1 byte and 5 MB.' }, { status: 413 })
    }
    if (type && !['ASSESSMENT_CBT', 'EXAM_CBT', 'WEEKEND_ASSIGNMENT'].includes(type)) {
      return NextResponse.json({ error: 'Invalid assessment type.' }, { status: 400 })
    }
    if (!Number.isInteger(duration) || duration < 1 || duration > 480) {
      return NextResponse.json({ error: 'Assessment duration must be between 1 and 480 minutes.' }, { status: 400 })
    }

    const teacherProfile = await db.query.teacher.findFirst({ where: eq(teacher.userId, session.user.id) })
    if (!teacherProfile) return NextResponse.json({ error: 'Teacher profile not found' }, { status: 403 })

    const text = await file.text()
    const data = parseCSV(text) as Record<string, string>[]

    if (!data || data.length === 0) {
      return NextResponse.json({ error: 'CSV file is empty or contains no valid records.' }, { status: 400 })
    }
    if (data.length > 1000) return NextResponse.json({ error: 'CSV imports are limited to 1,000 questions.' }, { status: 413 })

    // Validate rows rigorously
    const invalidRows: string[] = []
    data.forEach((row, idx) => {
      const qText = row.questionText || row.question
      if (!qText || !qText.trim()) {
        invalidRows.push(`Row ${idx + 1}: Missing question text`)
      }
      const answer = row.correctAnswer || row.answer || row.correct
      if (!answer || !answer.trim()) {
        invalidRows.push(`Row ${idx + 1}: Missing correct answer`)
      }
    })

    if (invalidRows.length > 0) {
      return NextResponse.json({
        error: `CSV validation failed: ${invalidRows.slice(0, 5).join('; ')}${invalidRows.length > 5 ? ` and ${invalidRows.length - 5} more errors` : ''}`
      }, { status: 400 })
    }

    // If no existing assessmentId provided, require valid subject and term records
    if (!assessmentId) {
      if (!subjectId) {
        return NextResponse.json({ error: 'Explicit subjectId is required when creating a new assessment.' }, { status: 400 })
      }

      const existingSubject = await db.query.subject.findFirst({ where: eq(subject.id, subjectId) })
      if (!existingSubject) {
        return NextResponse.json({ error: 'Specified subject does not exist.' }, { status: 400 })
      }
      const assignments = await db.query.teacherOnSubject.findMany({
        where: and(eq(teacherOnSubject.teacherId, teacherProfile.id), eq(teacherOnSubject.subjectId, existingSubject.id)),
      })
      const assignedClasses = assignments.length
        ? await db.query.class_.findMany({ where: eq(class_.schoolId, teacherProfile.schoolId || '') })
        : []
      if (!assignedClasses.some((item) => assignments.some((assignment) => assignment.classId === item.id))) {
        return NextResponse.json({ error: 'You can only create assessments for an assigned subject and class.' }, { status: 403 })
      }

      let currentTerm = await db.query.term.findFirst({ where: eq(term.isCurrent, true) })
      if (!currentTerm) {
        const allTerms = await db.query.term.findMany()
        currentTerm = allTerms[0]
      }

      if (!currentTerm) {
        return NextResponse.json({ error: 'No active academic term found. Please contact administrator.' }, { status: 400 })
      }

      const newId = randomUUID()
      await db.insert(assessment).values({
        id: newId,
        schoolId: teacherProfile.schoolId || null,
        title,
        description: 'Bulk CSV Imported Assessment',
        subjectId: existingSubject.id,
        termId: currentTerm.id,
        createdBy: teacherProfile.id,
        duration: duration || 60,
        type,
        status: 'pending_approval',
        passingScore: 40,
        totalPoints: data.reduce((sum, row) => sum + (parseInt(row.marks || row.points || '1', 10) || 1), 0),
        createdAt: new Date(),
        updatedAt: new Date(),
      })

      assessmentId = newId
    } else {
      // Ensure owned assessment exists and set status to pending_approval
      const owned = await db.query.assessment.findFirst({
        where: and(eq(assessment.id, assessmentId), eq(assessment.createdBy, teacherProfile.id))
      })
      if (!owned) return NextResponse.json({ error: 'Assessment not found or permission denied' }, { status: 404 })

      await db.update(assessment)
        .set({ status: 'pending_approval', updatedAt: new Date() })
        .where(eq(assessment.id, assessmentId))
    }

    const questionsToInsert = data.map((row, index) => {
      const marks = Math.max(1, Math.min(100, parseInt(row.marks || row.points || '1', 10) || 1))
      let parsedOptions: string[] | null = null
      if (row.options) {
        try {
          const parsed = row.options.startsWith('[') ? JSON.parse(row.options) as unknown : row.options.split(';')
          parsedOptions = Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')
            ? parsed.map((item) => item.trim())
            : null
        } catch {
          parsedOptions = [row.options]
        }
      } else if (row.optionA || row.optionB) {
        parsedOptions = [row.optionA, row.optionB, row.optionC, row.optionD].filter(Boolean)
      }

      return {
        id: randomUUID(),
        assessmentId,
        questionText: (row.questionText || row.question).trim(),
        questionType: normalizeQuestionType(row.questionType),
        points: marks,
        options: parsedOptions ? JSON.stringify(parsedOptions) : null,
        correctAnswer: (row.correctAnswer || row.answer || row.correct).trim(),
        imageUrl: row.imageUrl || row.image || row.image_url || null,
        explanation: row.explanation || null,
        order: index + 1,
      }
    })

    await db.insert(assessmentQuestion).values(questionsToInsert)

    return NextResponse.json({ success: true, count: questionsToInsert.length, assessmentId })
  } catch (error) {
    console.error('CSV import failed:', error)
    return NextResponse.json({ error: safeErrorMessage(error, 'The assessment file could not be imported. Please review it and try again.') }, { status: 500 })
  }
}

function normalizeQuestionType(value: string | undefined) {
  const normalized = (value || '').trim().toUpperCase().replace(/[\s-]+/g, '_')
  const aliases: Record<string, string> = {
    '': 'MCQ_SINGLE', MULTIPLE_CHOICE: 'MCQ_SINGLE', MCQ: 'MCQ_SINGLE',
    SINGLE_CHOICE: 'MCQ_SINGLE', MULTIPLE_SELECT: 'MCQ_MULTIPLE',
    FILL_IN_THE_BLANK: 'FILL_BLANK',
  }
  const type = aliases[normalized] || normalized
  if (!['MCQ_SINGLE', 'MCQ_MULTIPLE', 'TRUE_FALSE', 'SHORT_ANSWER', 'FILL_BLANK'].includes(type)) {
    throw new Error(`Unsupported question type: ${value}`)
  }
  return type
}
