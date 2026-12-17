import Link from 'next/link'
import { ArrowLeft, GraduationCap } from 'lucide-react'

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-[#f3f5f2]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4">
          <Link href="/" className="flex items-center gap-2 font-black text-slate-950">
            <GraduationCap className="size-6 text-emerald-800" aria-hidden="true" />
            EL LEARNERS APP
          </Link>
          <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-950">
            <ArrowLeft className="size-4" aria-hidden="true" /> Back to home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-14 sm:py-20">
        <div className="mb-12 max-w-3xl">
          <p className="text-sm font-semibold text-emerald-800">Clear prices for schools and families</p>
          <h1 className="mt-3 text-4xl font-black leading-tight tracking-tight text-slate-950 sm:text-5xl">
            Choose the registration that fits your school community.
          </h1>
          <p className="mt-5 text-base leading-7 text-slate-600">
            Prices are in Nigerian naira. Paystack processing charges, if applicable, are shown at checkout.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <article className="flex flex-col border-t-4 border-emerald-800 bg-white p-7 sm:p-10">
            <p className="text-sm font-semibold text-slate-600">School registration</p>
            <p className="mt-5 text-4xl font-black tracking-tight text-slate-950 sm:text-5xl">
              ₦30,000 <span className="text-base font-semibold text-slate-500">every 2 months</span>
            </p>
            <p className="mt-5 max-w-xl leading-7 text-slate-600">
              Provides EL LEARNERS platform access for the school and covers teacher registrations for that subscription period.
            </p>
            <Link href="/school-registration" className="mt-8 inline-flex min-h-11 w-fit items-center rounded-lg bg-emerald-900 px-5 text-sm font-bold text-white hover:bg-emerald-950">
              Register a school
            </Link>
          </article>

          <article className="flex flex-col border-t-4 border-amber-500 bg-white p-7 sm:p-10">
            <p className="text-sm font-semibold text-slate-600">Student / pupil registration</p>
            <p className="mt-5 text-4xl font-black tracking-tight text-slate-950 sm:text-5xl">
              ₦2,000 <span className="text-base font-semibold text-slate-500">per learner, per term</span>
            </p>
            <p className="mt-5 max-w-xl leading-7 text-slate-600">
              Covers the learner’s registration and includes one linked parent account.
            </p>
            <Link href="/auth/signup/student-registration" className="mt-8 inline-flex min-h-11 w-fit items-center rounded-lg border border-slate-300 px-5 text-sm font-bold text-slate-900 hover:border-emerald-800 hover:text-emerald-900">
              Register a learner
            </Link>
          </article>
        </div>

        <p className="mt-6 max-w-3xl text-sm leading-6 text-slate-500">
          Learners, parents, and teachers use the school registration code to connect their accounts to the right school. Ask the school administration for its code.
        </p>
        <Link href="/#learn-ai" className="mt-8 inline-flex text-sm font-semibold text-emerald-900 underline underline-offset-4">
          Explore Learn AI
        </Link>
      </main>
    </div>
  )
}
