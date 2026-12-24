import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { schoolRegistrationApplication } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import {
  getParentProfile,
  getStudentProfile,
  getTeacherProfile,
  createTeacherProfile,
  createStudentProfile,
  createParentProfile,
} from '@/app/actions/user'

export const dynamic = 'force-dynamic'

/** Routes all roles to their respective dashboards based on Supabase database roles. */
export default async function DashboardRedirect() {
  try {
    const session = await auth.getSession()
    if (!session?.user) {
      redirect('/auth/signin?error=Please sign in to continue')
    }

    const schoolApplication = await db.query.schoolRegistrationApplication.findFirst({
      where: eq(schoolRegistrationApplication.applicantEmail, session.user.email.trim().toLowerCase()),
      columns: { approvalStatus: true },
    })
    if (schoolApplication && schoolApplication.approvalStatus !== 'APPROVED') {
      redirect('/registration-waiting-room')
    }

    // Check if user has explicit role record in Supabase userRole table or identities
    const role = (session.user.role || '').toUpperCase()

    if (!role || role === 'NONE') {
      redirect('/setup-role')
    }

    switch (role) {
      case 'SUPER_ADMIN':
        return redirect('/dashboard/super-admin/overview')

      case 'SCHOOL_ADMIN':
      case 'ADMIN':
        return redirect('/dashboard/admin/overview')

      case 'TEACHER': {
        let hasProfile = false
        try {
          const profile = await getTeacherProfile(session.user.id)
          if (profile) {
            hasProfile = true
          } else {
            hasProfile = Boolean(await createTeacherProfile({}))
          }
        } catch (e) {
          console.warn('Teacher profile resolution error in DashboardRedirect:', e)
        }
        return redirect(hasProfile ? '/dashboard/teacher/overview' : '/setup-role/teacher')
      }

      case 'PARENT': {
        let hasProfile = false
        try {
          const profile = await getParentProfile(session.user.id)
          if (profile) {
            hasProfile = true
          } else {
            hasProfile = Boolean(await createParentProfile({}))
          }
        } catch (e) {
          console.warn('Parent profile resolution error in DashboardRedirect:', e)
        }
        return redirect(hasProfile ? '/dashboard/parent/overview' : '/setup-role/parent')
      }

      case 'STUDENT':
      case 'PUPIL': {
        let hasProfile = false
        try {
          const profile = await getStudentProfile(session.user.id)
          if (profile) {
            hasProfile = true
          } else {
            hasProfile = Boolean(await createStudentProfile({}))
          }
        } catch (e) {
          console.warn('Student profile resolution error in DashboardRedirect:', e)
        }
        return redirect(hasProfile ? '/dashboard/student/overview' : '/setup-role/student')
      }

      default:
        return redirect('/setup-role')
    }
  } catch (err: unknown) {
    if (isRedirectError(err)) {
      throw err
    }

    console.error('DashboardRedirect uncaught exception:', err)
    redirect('/auth/signin?error=Dashboard redirection error. Please sign in again.')
  }
}

function isRedirectError(error: unknown) {
  if (!(error instanceof Error)) return false
  const digest = typeof error === 'object' && 'digest' in error ? error.digest : undefined
  return (typeof digest === 'string' && digest.startsWith('NEXT_REDIRECT')) ||
    error.message === 'NEXT_REDIRECT' ||
    error.name === 'RedirectError'
}
