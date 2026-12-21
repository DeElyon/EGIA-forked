import { createClient } from '@/utils/supabase/server'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Footer } from '@/components/footer'
import { ThemeToggle } from '@/components/ThemeToggle'
import { ContactForm } from '@/components/ContactForm'
import { RealtimeStats } from '@/components/realtime/RealtimeStats'
import { AppDemoTrigger } from '@/components/demo/AppDemoTrigger'
import {
  CheckCircle2,
  BookOpen,
  ShieldCheck,
  Monitor,
  Trophy,
  ArrowRight,
  GraduationCap,
  MessageSquare,
  Phone,
  Sparkles,
  BarChart3,
  Lock,
  Smartphone,
  Laptop,
  Users
} from 'lucide-react'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"

export const dynamic = 'force-dynamic'

export default async function LandingPage() {
  let user: Record<string, unknown> | null = null
  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)
    const { data } = await supabase.auth.getUser()
    user = (data?.user as unknown as Record<string, unknown>) ?? null
  } catch (err) {
    console.error('Error fetching user on landing page:', err)
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-slate-950 font-sans transition-colors duration-300">
      {/* Navigation */}
      <header className="sticky top-0 z-50 w-full border-b border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md">
        <div className="container mx-auto px-4 h-20 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="bg-amber-600 group-hover:bg-amber-500 p-2 rounded-xl transition-all shadow-md shadow-amber-600/20">
              <GraduationCap className="text-white w-6 h-6" />
            </div>
            <span className="font-black text-xl tracking-tight text-slate-900 dark:text-white uppercase">
              EL LEARNERS <span className="text-amber-600 dark:text-amber-500">APP</span>
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6">
            <Link href="#about" className="text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 transition-colors">About</Link>
            <Link href="#features" className="text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 transition-colors">Features</Link>
            <Link href="#pricing" className="text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 transition-colors">Pricing</Link>
            <Link href="#elites" className="text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 transition-colors">ELITES Academy</Link>
            <Link href="#testimonials" className="text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 transition-colors">Success</Link>
            <Link href="#faq" className="text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 transition-colors">FAQ</Link>
            <Link href="/privacy" className="text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 transition-colors">Privacy</Link>
            <Link href="/terms" className="text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 transition-colors">Terms</Link>
            <AppDemoTrigger variant="header" />
            <ThemeToggle />
            {user ? (
              <Link href="/dashboard-redirect">
                <Button className="bg-slate-900 hover:bg-slate-800 dark:bg-amber-600 dark:hover:bg-amber-500 text-white rounded-xl px-6 font-black shadow-lg">DASHBOARD</Button>
              </Link>
            ) : (
              <div className="flex items-center gap-3">
                <Link href="/auth/signin">
                  <Button variant="ghost" className="text-slate-600 dark:text-slate-300 font-black hover:text-amber-600">LOGIN</Button>
                </Link>
                <Link href="/auth/signup">
                  <Button className="bg-amber-600 hover:bg-amber-700 text-white rounded-xl px-6 font-black shadow-lg shadow-amber-200 dark:shadow-amber-900/30">JOIN US</Button>
                </Link>
              </div>
            )}
          </nav>

          {/* Mobile Actions */}
          <div className="flex md:hidden items-center gap-2">
            <ThemeToggle />
            <Link href="/auth/signin">
              <Button size="sm" variant="ghost" className="font-bold">Sign in</Button>
            </Link>
            {!user && <Link href="/auth/signup">
              <Button size="sm" className="rounded-lg bg-amber-600 font-bold text-white hover:bg-amber-700">Get started</Button>
            </Link>}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative isolate flex min-h-[min(44rem,72svh)] items-center overflow-hidden bg-slate-950 text-white">
          <img
            src="https://images.unsplash.com/photo-1577896851231-70ef18881754?auto=format&fit=crop&q=85&w=2200"
            alt="Students learning together in a classroom"
            className="absolute inset-0 size-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-slate-950/60" aria-hidden="true" />
          <div className="container relative z-10 mx-auto px-4 py-14 sm:py-20">
            <div className="max-w-4xl">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 border border-white/25 text-white text-xs sm:text-sm font-black mb-6 tracking-widest uppercase">
              <Trophy className="w-4 h-4 text-amber-300" /> Built for Nigerian schools and families
            </div>
            <h1 className="text-5xl sm:text-6xl lg:text-7xl font-black text-white mb-6 leading-tight">
              EL LEARNERS APP
            </h1>
            <p className="text-base sm:text-xl text-white/90 mb-8 leading-relaxed max-w-3xl font-medium">
              A connected school platform for learning, assessments, school operations, and timely family updates.
            </p>
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 sm:gap-4">
              <AppDemoTrigger variant="hero" className="w-full sm:w-auto" />
              <Link href="/auth/signup" className="w-full sm:w-auto">
                <Button size="lg" className="w-full sm:w-auto bg-amber-600 hover:bg-amber-700 text-white h-12 sm:h-14 px-6 sm:px-8 rounded-xl font-black text-base shadow-xl group transition-all">
                  REGISTER YOUR SCHOOL <ArrowRight className="ml-2 group-hover:translate-x-1 transition-transform" />
                </Button>
              </Link>
              <Link href="/auth/signin" className="w-full sm:w-auto">
                <Button size="lg" variant="outline" className="w-full sm:w-auto border-white/50 bg-white/10 hover:bg-white/20 text-white h-12 sm:h-14 px-6 sm:px-8 rounded-xl font-black text-base transition-all">
                  SIGN IN
                </Button>
              </Link>
              <Link href="/utility" className="w-full sm:w-auto">
                <Button size="lg" variant="outline" className="w-full sm:w-auto border-amber-300/70 bg-amber-300/10 hover:bg-amber-300/20 text-white h-12 sm:h-14 px-6 sm:px-8 rounded-xl font-black text-base transition-all">
                  BUY AIRTIME & DATA
                </Button>
              </Link>
            </div>
            </div>
          </div>
        </section>

        {/* Gallery / Campus Spotlight */}
        <section className="py-12 bg-white border-b border-slate-100">
          <div className="container mx-auto px-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="relative h-64 rounded-3xl overflow-hidden shadow-lg group">
                <img
                  src="https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&q=80&w=800"
                  alt="Students Studying"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent p-6 flex items-end">
                  <span className="text-white font-black text-lg tracking-tight">Interactive Learning Hub</span>
                </div>
              </div>
              <div className="relative h-64 rounded-3xl overflow-hidden shadow-lg group">
                <img
                  src="https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&q=80&w=800"
                  alt="Modern Classroom"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent p-6 flex items-end">
                  <span className="text-white font-black text-lg tracking-tight">State-of-the-Art Classrooms</span>
                </div>
              </div>
              <div className="relative h-64 rounded-3xl overflow-hidden shadow-lg group">
                <img
                  src="https://images.unsplash.com/photo-1580582932707-520aed937b7b?auto=format&fit=crop&q=80&w=800"
                  alt="School Campus"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent p-6 flex items-end">
                  <span className="text-white font-black text-lg tracking-tight">Modern Educational Environment</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* About Us */}
        <section id="about" className="py-20 sm:py-32 bg-white">
          <div className="container mx-auto px-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 lg:gap-24 items-center">
              <div className="relative group">
                <div className="aspect-[4/3] sm:aspect-[3/4] bg-slate-900 rounded-3xl sm:rounded-[3rem] overflow-hidden shadow-2xl relative border-8 sm:border-[12px] border-slate-100 flex items-center justify-center p-8">
                   <img
                     src="https://images.unsplash.com/photo-1577896851231-70ef18881754?auto=format&fit=crop&q=80&w=1000"
                     alt="EL Learners School Facility"
                     className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                   />
                   <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/20 to-transparent p-8 flex flex-col justify-end relative z-10">
                     <div className="text-left space-y-2">
                       <GraduationCap className="w-12 h-12 text-amber-500" />
                       <h3 className="text-2xl font-black text-white uppercase tracking-wider">EL LEARNERS CAMPUS</h3>
                       <p className="text-slate-200 text-sm font-bold max-w-xs">Empowering Educational Excellence across Nigeria</p>
                     </div>
                   </div>
                </div>
              </div>
              <div className="space-y-8 sm:space-y-10">
                <div className="inline-block px-6 py-2 rounded-full bg-amber-100 text-amber-700 text-xs font-black uppercase tracking-[0.2em]">Our Platform</div>
                <h2 className="text-4xl sm:text-5xl lg:text-6xl font-black text-slate-900 tracking-tighter leading-tight">Committed to Academic Rigor</h2>
                <p className="text-slate-600 text-lg sm:text-xl leading-relaxed font-medium">
                  At EL LEARNERS, we don't just teach; we inspire. Our curriculum is designed to challenge students
                  intellectually while grounding them in moral discipline.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  {[
                    "Global Standard",
                    "Moral Leadership",
                    "Tech-First Lab",
                    "Secure Campus"
                  ].map((item, i) => (
                    <div key={i} className="flex items-center gap-4">
                      <div className="bg-amber-500 p-2.5 rounded-xl shadow-md shadow-amber-200">
                        <CheckCircle2 className="text-white w-5 h-5" />
                      </div>
                      <span className="font-black text-slate-800 text-base sm:text-lg tracking-tight">{item}</span>
                    </div>
                  ))}
                </div>
                <Link href="#contact" className="inline-block">
                  <Button variant="outline" className="h-12 sm:h-14 px-8 rounded-xl font-black text-slate-900 border-2 border-slate-900 hover:bg-slate-900 hover:text-white transition-all">
                    GET IN TOUCH
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Features Grid */}
        <section id="features" className="py-28 sm:py-36 bg-[#F8FAFC] relative overflow-hidden">
          <div className="container mx-auto px-4 relative z-10">
            <div className="text-center mb-20 space-y-4 max-w-3xl mx-auto">
              <div className="inline-flex items-center gap-2 px-6 py-2 rounded-full bg-slate-900 text-amber-400 text-xs font-black uppercase tracking-[0.3em]">
                <Sparkles className="w-4 h-4 text-amber-400" /> Platform Superpowers
              </div>
              <h2 className="text-4xl sm:text-6xl font-black text-slate-900 tracking-tight">
                All-in-One Smart Educational Infrastructure
              </h2>
              <p className="text-slate-600 text-lg sm:text-xl font-medium">
                Designed for modern schools, dedicated teachers, ambitious students, and engaged parents across Nigeria.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {[
                {
                  title: "Online Exam Prep (SSS2/SSS3)",
                  desc: "WAEC, NECO & JAMB intensive practice questions and video classes across Science, Arts, and Commercial departments with custom username access codes and 3-week subscription locking.",
                  icon: GraduationCap,
                  color: "bg-amber-600 shadow-amber-200",
                  badge: "WAEC / NECO / JAMB"
                },
                {
                  title: "Dual-Stream CBT Proctoring",
                  desc: "Anti-cheat timed examinations with dual webcam and audio stream monitoring, face obstruction telemetry, and auto-submission algorithms.",
                  icon: Monitor,
                  color: "bg-blue-600 shadow-blue-200",
                  badge: "Webcam & Mic AI"
                },
                {
                  title: "Parent Sync Portal",
                  desc: "Parents receive live updates on child attendance, CBT test scores, report cards, and fee receipts directly on their dashboard.",
                  icon: ShieldCheck,
                  color: "bg-emerald-600 shadow-emerald-200",
                  badge: "Live Notifications"
                },
                {
                  title: "Learn AI School Assistant",
                  desc: "A role-aware learning assistant for students, teachers, parents, and school teams. Learn AI uses each school's configured learning guidance and registered class levels to shape its answers, with a daily allowance and optional monthly token packs.",
                  icon: Sparkles,
                  color: "bg-cyan-700 shadow-cyan-200",
                  badge: "School-Aware AI"
                },
                {
                  title: "Digital E-Library & Notes",
                  desc: "Comprehensive repository of approved syllabus textbooks, digital notes, video tutorials, and past exam questions with DOCX and PDF uploads.",
                  icon: BookOpen,
                  color: "bg-purple-600 shadow-purple-200",
                  badge: "Curriculum Aligned"
                },
                {
                  title: "Automated Report Cards",
                  desc: "Instant generation of Broadsheets and termly report cards with automated grade calculation, endorsement workflows, and principal remarks.",
                  icon: BarChart3,
                  color: "bg-rose-600 shadow-rose-200",
                  badge: "One-Click Export"
                },
                {
                  title: "Online Payments & Ledger",
                  desc: "PCI-DSS certified online tuition fee collection, auto-receipt generation, dual database verification, and real-time financial ledger tracking.",
                  icon: Lock,
                  color: "bg-indigo-600 shadow-indigo-200",
                  badge: "Military-Grade Security"
                }
              ].map((f, i) => (
                <Card key={i} className="border border-slate-200/80 shadow-lg hover:shadow-2xl hover:-translate-y-2 transition-all duration-500 rounded-3xl bg-white group overflow-hidden">
                  <CardContent className="p-8 sm:p-10 space-y-6">
                    <div className="flex items-center justify-between">
                      <div className={`w-16 h-16 rounded-2xl flex items-center justify-center ${f.color} text-white shadow-lg group-hover:scale-110 transition-transform duration-500`}>
                        <f.icon size={30} />
                      </div>
                      <span className="text-[11px] font-black uppercase tracking-wider px-3 py-1 rounded-full bg-slate-100 text-slate-700">
                        {f.badge}
                      </span>
                    </div>
                    <h3 className="text-2xl font-black text-slate-900 tracking-tight">{f.title}</h3>
                    <p className="text-slate-600 text-base leading-relaxed font-medium">{f.desc}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        <section id="learn-ai" className="border-y border-slate-200 bg-white py-16 sm:py-24">
          <div className="container mx-auto grid max-w-7xl gap-10 px-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(20rem,0.9fr)] lg:items-center lg:gap-16">
            <div className="space-y-5">
              <p className="inline-flex items-center gap-2 text-xs font-bold uppercase text-emerald-800">
                <Sparkles className="size-4" aria-hidden="true" /> Learn AI
              </p>
              <h2 className="max-w-2xl text-3xl font-bold leading-tight text-slate-950 sm:text-4xl">
                A school-aware AI learning assistant, built into EL LEARNERS
              </h2>
              <p className="max-w-2xl text-base leading-7 text-slate-600">
                Learn AI uses a signed-in person&apos;s role, their active school, and the school&apos;s learning guidance to shape educational help. Students can explore lessons and practice concepts; teachers can develop explanations and lesson ideas; parents can get practical ways to support learning.
              </p>
              <div className="flex flex-col gap-3 pt-1 sm:flex-row">
                <Link href="/auth/signin">
                  <Button className="min-h-11 w-full rounded-lg bg-emerald-800 px-5 font-semibold text-white hover:bg-emerald-900 sm:w-auto">
                    Sign in to open Learn AI <ArrowRight className="ml-2 size-4" aria-hidden="true" />
                  </Button>
                </Link>
                <Link href="/auth/signup" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-slate-800 hover:border-emerald-800 hover:text-emerald-900">
                  Create an account
                </Link>
              </div>
            </div>

            <div className="divide-y divide-slate-200 border-y border-slate-200">
              <div className="py-4 sm:py-5">
                <h3 className="text-sm font-bold text-slate-900">Guidance shaped for your school</h3>
                <p className="mt-1 text-sm leading-6 text-slate-600">School instructions and class levels provide context, while the signed-in role guides the tone and kind of help.</p>
              </div>
              <div className="py-4 sm:py-5">
                <h3 className="text-sm font-bold text-slate-900">A clear daily allowance</h3>
                <p className="mt-1 text-sm leading-6 text-slate-600">Each account receives 23 free chat credits that renew every 24 hours. Optional packs contain 35 tokens for ₦5,200, 50 for ₦6,800, 75 for ₦8,000, or 100 for ₦10,400.</p>
              </div>
              <div className="py-4 sm:py-5">
                <h3 className="text-sm font-bold text-slate-900">Transparent limits</h3>
                <p className="mt-1 text-sm leading-6 text-slate-600">Token packs are one-time online purchases and expire after 30 days. Learn AI does not retrieve private student records or perform school administration actions; AI answers can be incomplete, so verify important information.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="pricing" className="bg-[#f3f5f2] py-20 sm:py-28">
          <div className="container mx-auto max-w-7xl px-4">
            <div className="mb-12 grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
              <div>
                <p className="text-sm font-semibold text-emerald-800">Straightforward school pricing</p>
                <h2 className="mt-3 max-w-3xl text-4xl font-black leading-tight tracking-tight text-slate-950 sm:text-5xl">
                  One platform for the school. A clear fee for each learner.
                </h2>
              </div>
              <p className="max-w-md text-base leading-7 text-slate-600">
                Every price below is in Nigerian naira. Paystack processing charges, if applicable, are shown at checkout.
              </p>
            </div>

            <div className="grid gap-px overflow-hidden rounded-2xl border border-slate-300 bg-slate-300 md:grid-cols-2">
              <article className="bg-white p-7 sm:p-10">
                <p className="text-sm font-semibold text-slate-600">School registration</p>
                <p className="mt-5 text-4xl font-black tracking-tight text-slate-950 sm:text-5xl">
                  ₦30,000 <span className="text-base font-semibold text-slate-500">/ every 2 months</span>
                </p>
                <p className="mt-4 max-w-xl leading-7 text-slate-600">
                  Supports the school’s EL LEARNERS platform access and registration of its teachers for the subscription period.
                </p>
                <Link href="/school-registration" className="mt-7 inline-flex min-h-11 items-center rounded-lg bg-slate-950 px-5 text-sm font-bold text-white hover:bg-emerald-900">
                  Register a school
                </Link>
              </article>
              <article className="bg-white p-7 sm:p-10">
                <p className="text-sm font-semibold text-slate-600">Student / pupil registration</p>
                <p className="mt-5 text-4xl font-black tracking-tight text-slate-950 sm:text-5xl">
                  ₦2,000 <span className="text-base font-semibold text-slate-500">/ learner, per term</span>
                </p>
                <p className="mt-4 max-w-xl leading-7 text-slate-600">
                  Covers one learner’s registration and includes linking one parent account to that learner.
                </p>
                <Link href="/auth/signup/student-registration" className="mt-7 inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-5 text-sm font-bold text-slate-900 hover:border-emerald-800 hover:text-emerald-900">
                  Register a learner
                </Link>
              </article>
            </div>
            <p className="mt-4 text-sm leading-6 text-slate-500">
              Existing school registration codes are used to connect learners, parents, and teachers to the right school.
            </p>
            <Link href="/pricing" className="mt-3 inline-flex text-sm font-semibold text-emerald-900 underline underline-offset-4">
              View pricing details
            </Link>
          </div>
        </section>

        <section id="elites" className="bg-slate-950 py-20 text-white sm:py-28">
          <div className="container mx-auto grid max-w-7xl gap-12 px-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(18rem,0.9fr)] lg:items-center">
            <div>
              <p className="text-sm font-semibold text-amber-300">ELITES Mentorship / Academy</p>
              <h2 className="mt-4 max-w-3xl text-4xl font-black leading-tight tracking-tight sm:text-5xl">
                Learn technology together, with tutors in person.
              </h2>
              <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-300">
                ELITES trains schools, parents, teachers, students, and pupils across technology. Join practical, tutor-led physical classes at ELITES school centres.
              </p>
              <Link href="#contact" className="mt-8 inline-flex min-h-12 items-center rounded-lg bg-amber-400 px-6 text-sm font-bold text-slate-950 hover:bg-amber-300">
                Ask about a centre or class
              </Link>
            </div>
            <div className="grid grid-cols-2 border-l border-t border-slate-700">
              {[
                { label: 'Schools', icon: GraduationCap },
                { label: 'Parents', icon: Users },
                { label: 'Teachers', icon: BookOpen },
                { label: 'Students & pupils', icon: Laptop },
              ].map(({ label, icon: Icon }) => (
                <div key={label} className="border-b border-r border-slate-700 p-5 sm:p-7">
                  <Icon className="size-6 text-amber-300" aria-hidden="true" />
                  <p className="mt-4 text-sm font-semibold text-white">{label}</p>
                  <p className="mt-1 text-sm text-slate-400">Practical tech learning</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="border-b border-slate-200 bg-white py-12">
          <div className="container mx-auto flex max-w-7xl flex-col gap-5 px-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <div className="rounded-xl bg-emerald-100 p-3 text-emerald-900">
                <Smartphone className="size-6" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-slate-950">Need a top-up or utility payment?</h2>
                <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
                  Buy supported airtime, data, and other bill services without creating an EL LEARNERS account. An email is required for Paystack checkout.
                </p>
              </div>
            </div>
            <Link href="/utility" className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg bg-emerald-900 px-5 text-sm font-bold text-white hover:bg-emerald-950">
              Open utility payments
            </Link>
          </div>
        </section>

        {/* Testimonials */}
        <section id="testimonials" className="bg-white py-20 sm:py-28">
          <div className="container mx-auto px-4">
            <div className="flex flex-col md:flex-row justify-between items-end gap-8 mb-12 sm:mb-16">
               <div className="space-y-6">
                  <div className="inline-block px-8 py-2 rounded-full bg-amber-100 text-amber-700 text-xs font-black uppercase tracking-[0.3em]">Testimonials</div>
                  <h2 className="text-4xl sm:text-5xl md:text-6xl font-black text-slate-900 tracking-tighter">Voices of Success</h2>
               </div>
               <p className="text-slate-500 text-base sm:text-lg font-medium max-w-md">Our results speak for themselves. Hear from those who experienced EL LEARNERS firsthand.</p>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
               {[
                 {
                   name: "Mrs. Adebayo",
                   role: "Parent of 3 Students",
                   quote: "The transparency is refreshing. I get my children's CBT results before they even get home from school."
                 },
                 {
                   name: "Olawale John",
                   role: "Student on EL LEARNERS",
                   quote: "The academic rigor at EL LEARNERS prepared me for the competitive world of STEM. I am forever grateful."
                 },
                 {
                   name: "Dr. Evans",
                   role: "A School Admin",
                   quote: "Truly a world-class academy. The digital library and expert tutors make it a center of excellence."
                 }
               ].map((t, i) => (
                 <Card key={i} className="relative rounded-2xl border border-slate-200 bg-slate-50 p-6 sm:p-8 transition-all duration-300 hover:bg-white hover:shadow-xl">
                    <MessageSquare className="absolute right-6 top-6 h-12 w-12 text-amber-500/10" aria-hidden="true" />
                    <CardContent className="relative z-10 space-y-7 p-0">
                       <p className="text-lg font-semibold italic leading-relaxed text-slate-700">"{t.quote}"</p>
                       <div className="flex items-center gap-4">
                          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-600 text-xl font-black text-white shadow-lg shadow-amber-200">
                            {t.name[0]}
                          </div>
                          <div>
                             <p className="font-bold text-slate-900">{t.name}</p>
                             <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t.role}</p>
                          </div>
                       </div>
                    </CardContent>
                 </Card>
               ))}
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section id="faq" className="bg-slate-950 py-20 text-white sm:py-28">
          <div className="container mx-auto px-4">
            <div className="max-w-4xl mx-auto">
               <div className="mb-12 space-y-4 text-center sm:mb-16">
                  <h2 className="text-4xl font-black tracking-tight sm:text-5xl md:text-6xl">Everything You <span className="text-amber-500">Need to Know</span></h2>
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-400">Support & Admissions FAQ</p>
               </div>
               <Accordion type="single" collapsible className="space-y-6">
                  {[
                    {
                      q: "What are the requirements for admission?",
                      a: "Applicants are required to create a parent portal account, submit past academic records, and sit for a placement assessment in Mathematics and English."
                    },
                    {
                      q: "How secure is the online payment system?",
                      a: "We use secure payment processing to protect your transactions and payment information."
                    },
                    {
                      q: "Is the CBT system mobile-friendly?",
                      a: "Absolutely. Our CBT platform is fully responsive, allowing students to take mock exams and quizzes on any modern smartphone or tablet."
                    },
                    {
                      q: "Can I communicate directly with teachers?",
                      a: "Yes. The Parent Portal includes an integrated messaging hub for direct, real-time communication with your child's subject and class teachers."
                    }
                  ].map((faq, i) => (
                    <AccordionItem key={i} value={`item-${i}`} className="overflow-hidden rounded-xl border border-white/10 bg-white/5 px-4 sm:px-6">
                      <AccordionTrigger className="py-5 text-left text-base font-semibold text-white hover:no-underline hover:text-amber-300 sm:text-lg">
                        {faq.q}
                      </AccordionTrigger>
                      <AccordionContent className="border-t border-white/10 pb-5 pt-4 text-sm leading-6 text-slate-300 sm:text-base">
                        {faq.a}
                      </AccordionContent>
                    </AccordionItem>
                  ))}
               </Accordion>
            </div>
          </div>
        </section>

        {/* Real-time Performance Metrics Bar */}
        <RealtimeStats />

        {/* Contact Section */}
        <section id="contact" className="bg-white py-20 sm:py-28">
          <div className="container mx-auto px-4">
            <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-2 lg:gap-16">
               <div className="space-y-10">
                  <div className="space-y-5">
                    <div className="inline-block rounded-full bg-emerald-100 px-4 py-2 text-xs font-bold uppercase tracking-wider text-emerald-800">Contact & Support</div>
                    <h2 className="text-4xl font-black leading-tight tracking-tight text-slate-900 sm:text-5xl">Get in touch with support</h2>
                    <p className="text-base leading-7 text-slate-600 sm:text-lg">Send a message and our support team will follow up.</p>
                  </div>
                  <div className="space-y-5">
                     <div className="flex items-start gap-4">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                           <Phone size={22} aria-hidden="true" />
                        </div>
                        <div>
                           <p className="mb-2 font-bold text-slate-900">WhatsApp support</p>
                           <a
                             href="https://wa.me/2348061908715"
                             target="_blank"
                             rel="noopener noreferrer"
                             className="text-sm font-semibold text-emerald-800 hover:underline sm:text-base"
                           >
                             Chat with us on WhatsApp
                           </a>
                        </div>
                     </div>
                     <div className="pl-16 text-sm text-slate-600">Email <a className="font-semibold text-emerald-800 hover:underline" href="mailto:elcoderssoftwares12@gmail.com">elcoderssoftwares12@gmail.com</a></div>
                  </div>
               </div>
               <ContactForm />
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="relative overflow-hidden bg-amber-600 py-20 sm:py-28">
          <div className="container mx-auto px-4 relative z-10 text-center max-w-4xl">
            <h2 className="mb-8 text-4xl font-black leading-tight tracking-tight text-white sm:text-6xl md:text-7xl">Join the future of <span className="text-slate-900">education</span></h2>
            <Link href="/school-registration">
              <Button size="lg" className="h-12 rounded-xl bg-white px-6 text-sm font-bold text-amber-800 shadow-xl hover:bg-amber-50 sm:h-14 sm:px-8 sm:text-base">
                Register your school
              </Button>
            </Link>
          </div>
          <div className="absolute top-0 right-0 w-[800px] h-[800px] bg-white/10 rounded-full -translate-y-1/2 translate-x-1/2 blur-[140px]" />
          <div className="absolute bottom-0 left-0 w-[1000px] h-[1000px] bg-black/10 rounded-full translate-y-1/2 -translate-x-1/2 blur-[160px]" />
        </section>
      </main>

      <Footer />
    </div>
  )
}
