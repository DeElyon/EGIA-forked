import type { Metadata, Viewport } from 'next'
import './globals.css'
import { RealtimeProvider } from '@/components/realtime/RealtimeProvider'
import { TimeThemeProvider } from '@/components/TimeThemeProvider'
import { FloatingSupportWidget } from '@/components/support/FloatingSupportWidget'
import { FloatingLearnAiWidget } from '@/components/learn-ai/FloatingLearnAiWidget'
import { DockChat } from '@/components/ui/DockChat'
import { CookieConsentBanner } from '@/components/CookieConsentBanner'
import { SessionInactivityGuard } from '@/components/auth/SessionInactivityGuard'
import { ConsentAwareAnalytics } from '@/components/ConsentAwareAnalytics'

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_SITE_URL || 'https://el-goodnews-academy.com'

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#1d4ed8',
}

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "EL LEARNERS APP - School Management, CBT & Learn AI for Nigeria",
    template: "%s | EL LEARNERS APP",
  },
  description: "A school management and CBT platform for Nigerian primary and secondary schools, with Learn AI guidance tailored to school context and user roles, attendance, fees, report cards, and parent updates.",
  keywords: [
    "EL LEARNERS APP",
    "School Management System",
    "Best School Management Portal Nigeria",
    "Smart School Management Portal",
    "School Registration Portal Nigeria",
    "Student Registration Software Nigeria",
    "Pupil Registration Portal",
    "Teacher Registration & Management System",
    "Parent Ward Tracking App Nigeria",
    "Super Admin School Management System",
    "Online School Fee Payments",
    "School Registration Payments",
    "CBT Portal Nigeria",
    "WAEC JAMB NECO CBT Practice Portal 2026",
    "Realtime Student Portal",
    "Primary School Portal Nigeria",
    "Secondary School Portal Nigeria",
    "Primary 3 to SSS 3 School Portal",
    "Automated Report Card Generator",
    "Parent Portal Nigeria",
    "Online Result Checker Nigeria",
    "FCM Realtime Push Notifications",
    "Primary Secondary School Management Software Nigeria",
    "Multi-tenant School Portal",
    "School Administration Software",
    "Digital Learning Platform",
    "Educational Management Information System EMIS Nigeria",
    "School Attendance Tracking App",
    "Report Card Endorsement System",
    "AI learning assistant for Nigerian schools",
    "Role-aware AI tutor for students and teachers",
    "School-configured AI study support",
    "Online CBT exam platform Nigeria",
    "Primary and secondary school management software",
    "Adult Education Management Portal",
    "School Application Approval System",
    "New School Portal 2026",
    "Computer Based Test Software"
  ],
  authors: [{ name: "ELCODERS", url: siteUrl }],
  creator: "ELCODERS",
  publisher: "ELCODERS",
  generator: "ELCODERS",
  icons: {
    icon: [
      { url: '/logo.svg', type: 'image/svg+xml' },
      { url: '/favicon.ico' }
    ],
    shortcut: '/logo.svg',
    apple: '/logo.svg',
  },
  manifest: '/manifest.webmanifest',
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: siteUrl,
    title: 'EL LEARNERS APP - Empowering Academic Excellence & Smart Schooling',
    description: 'School management, secure CBT assessments, parent updates, and role-aware Learn AI guidance configured for Nigerian schools.',
    siteName: 'EL LEARNERS APP',
    images: [
      {
        url: `${siteUrl}/og`,
        width: 1200,
        height: 630,
        alt: 'EL LEARNERS APP - Next-Gen Smart School Management & CBT Portal',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'EL LEARNERS APP - Next-Gen Smart School Management & CBT Portal',
    description: 'School management, CBT examinations, parent updates, and school-aware Learn AI learning support.',
    images: [`${siteUrl}/og`],
    creator: '@elcoders',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: "EL LEARNERS APP",
  },
  verification: {
    google: "KVhChvalPrqDzEZblsbANYolEv7pN-G7oJVqbGwONBg",
    other: {
      'msvalidate.01': 'CFD482447A3DF33A10F52180B8F1D508',
    },
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en">
      <body className="font-sans antialiased flex flex-col min-h-dvh">
        <div className="app-wave-backdrop" aria-hidden="true">
          <span className="app-wave app-wave-blue" />
          <span className="app-wave app-wave-green" />
          <span className="app-wave app-wave-red" />
        </div>
        <RealtimeProvider>
          <SessionInactivityGuard />
          <TimeThemeProvider />
          <div className="flex-1">
            {children}
          </div>
          <FloatingSupportWidget />
          <FloatingLearnAiWidget />
          <DockChat position="bottom-left" buttonSize={52} title="Support" subtitle="How can we help you?" buttonColor="#4f46e5" />
          <CookieConsentBanner />
        </RealtimeProvider>
        {process.env.NODE_ENV === 'production' && <ConsentAwareAnalytics />}
        {/* Simple inline PWA registration block */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js').then(function(reg) {
                    console.log('ServiceWorker registered with scope: ', reg.scope);
                  }, function(err) {
                    console.log('ServiceWorker registration failed: ', err);
                  });
                });
              }
            `
          }}
        />
      </body>
    </html>
  )
}
