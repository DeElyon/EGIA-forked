import { LockKeyhole, Mail } from 'lucide-react'

export function SchoolAccessLocked({ schoolName, adminEmail, message }: { schoolName: string; adminEmail: string; message?: string }) {
  return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10 text-white"><section className="w-full max-w-lg rounded-3xl border border-slate-700 bg-slate-900 p-7 text-center shadow-2xl sm:p-9">
    <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-300"><LockKeyhole className="size-6" /></div>
    <h1 className="mt-5 text-2xl font-semibold">School access is locked</h1>
    <p className="mt-3 text-sm leading-6 text-slate-300">{message || `${schoolName} must complete or renew its school subscription before school accounts can use the portal. Contact the Primary Administrator for an update.`}</p>
    {adminEmail && <a href={`mailto:${adminEmail}`} className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-600 px-4 text-sm font-semibold hover:bg-slate-800"><Mail className="size-4" />Contact administrator</a>}
  </section></main>
}
