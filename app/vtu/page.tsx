import Link from 'next/link'
import { ArrowLeft, GraduationCap } from 'lucide-react'
import { Footer } from '@/components/footer'
import { SuperAdminBillPurchase } from '@/components/admin/super-admin-bill-purchase'

export const dynamic = 'force-dynamic'

export default function PublicBillsPage() {
  return (
    <div className="min-h-screen bg-slate-50">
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
      <main className="mx-auto max-w-7xl px-4 py-10 sm:py-14">
        <div className="mb-8 max-w-2xl">
          <h1 className="text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">Bill services for everyone</h1>
          <p className="mt-3 text-base leading-7 text-slate-600">
            No account is needed. Enter an email address for your Paystack receipt, choose a service, and pay securely.
          </p>
        </div>
        <SuperAdminBillPurchase role="guest" />
      </main>
      <Footer />
    </div>
  )
}
