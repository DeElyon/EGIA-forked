import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { sql } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { sanitizeServerError } from '@/lib/errors'

export async function GET(request: NextRequest) {
  const session = await auth.getSession()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized session.' }, { status: 401 })
  const { searchParams } = new URL(request.url)
  const query = (searchParams.get('q') || '').trim().slice(0, 120)

  if (query.length < 2) {
    return NextResponse.json({ success: true, suggestions: [] })
  }

  try {
    const role = session.user.role?.toUpperCase()
    const schoolId = session.user.schoolId
    const tenantFilter = role === 'SUPER_ADMIN'
      ? sql`TRUE`
      : schoolId
        ? sql`(school_id = ${schoolId} OR school_id IS NULL)`
        : sql`school_id IS NULL`
    const pattern = `%${query}%`
    const titleRes = await db.execute(sql`
      SELECT title as text, 'title' as type FROM library_books
      WHERE deleted_at IS NULL AND ${tenantFilter}
        AND (title ILIKE ${pattern} OR array_to_string(authors, ' ') ILIKE ${pattern}
          OR description ILIKE ${pattern})
      ORDER BY title ASC LIMIT 5;
    `)

    // Search matching categories
    const categoryRes = await db.execute(sql`
      SELECT DISTINCT category as text, 'category' as type FROM library_books
      WHERE deleted_at IS NULL AND ${tenantFilter} AND category ILIKE ${pattern}
      ORDER BY category ASC LIMIT 3;
    `)

    const suggestions = [...titleRes, ...categoryRes]

    return NextResponse.json({
      success: true,
      suggestions
    })

  } catch (error) {
    const safeErr = sanitizeServerError('GET /api/library/autocomplete', error, 'Library suggestions are temporarily unavailable.')
    return NextResponse.json({ error: safeErr.error, requestId: safeErr.requestId }, { status: 500 })
  }
}
