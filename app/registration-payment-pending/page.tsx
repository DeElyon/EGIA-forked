import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Clock3, Mail } from 'lucide-react'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { school, student } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'

export const dynamic = 'force-dynamic'

export default async function RegistrationPaymentPendingPage() {
  const session = await auth.getSession()
  if (!session?.user) redirect('/auth/signin')
  const profile = await db.query.student.findFirst({ where: eq(student.userId, session.user.id) })
  if (!profile || profile.registrationStatus !== 'PENDING_PAYMENT' || profile.registrationPaid) redirect('/dashboard/student/overview')
  const schoolRecord = profile.schoolId ? await db.query.school.findFirst({
    where: eq(school.id, profile.schoolId), columns: { name: true, adminEmail: true },
  }) : null

  return <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
    <section className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-7 shadow-sm sm:p-10">
      <div className="flex size-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700"><Clock3 className="size-6" /></div>
      <h1 className="mt-6 text-2xl font-semibold tracking-tight text-slate-900">Your registration is awaiting payment</h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">Your account has been prepared for {schoolRecord?.name || 'your school'}, but student registration becomes active only after the school confirms the registration payment.</p>
      <div className="mt-6 rounded-2xl bg-slate-50 p-4 text-sm leading-6 text-slate-600">Please contact your school administrator. Once payment is confirmed, sign in again to open your student dashboard.</div>
      {schoolRecord?.adminEmail && <a href={`mailto:${schoolRecord.adminEmail}`} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl border border-indigo-200 px-4 text-sm font-semibold text-indigo-800 hover:bg-indigo-50"><Mail className="size-4" /> Email school administrator</a>}
      <div className="mt-8 border-t border-slate-100 pt-5"><Link href="/auth/signin" className="text-sm font-semibold text-slate-600 underline underline-offset-4 hover:text-slate-900">Return to sign in</Link></div>
    </section>
  </main>
}
