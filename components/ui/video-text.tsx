'use client'

import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

type VideoTextProps = {
  src: string
  children: ReactNode
  className?: string
}

export function VideoText({ src, children, className }: VideoTextProps) {
  const maskId = `video-text-mask-${useId().replaceAll(':', '')}`
  const label = typeof children === 'string' ? children : 'EL LEARNERS APP'

  return (
    <div
      role="img"
      aria-label={label}
      className={cn('relative isolate h-24 w-full overflow-hidden bg-[linear-gradient(105deg,#2563eb,#8b5cf6_55%,#ec4899)]', className)}
    >
      <video
        className="video-text-video absolute inset-0 h-full w-full object-cover"
        src={src}
        muted
        autoPlay
        loop
        playsInline
        preload="metadata"
        aria-hidden="true"
        onError={(event) => { event.currentTarget.style.display = 'none' }}
      />
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox="0 0 1000 120" preserveAspectRatio="xMidYMid meet">
        <defs>
          <mask id={maskId} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse">
            <rect width="1000" height="120" fill="white" />
            <text
              x="500"
              y="88"
              textAnchor="middle"
              fill="black"
              fontFamily="Inter, ui-sans-serif, system-ui, sans-serif"
              fontSize="83"
              fontWeight="900"
              letterSpacing="-2"
              textLength="925"
              lengthAdjust="spacingAndGlyphs"
            >
              {label}
            </text>
          </mask>
        </defs>
        <rect width="1000" height="120" fill="#0f172a" mask={`url(#${maskId})`} />
      </svg>
    </div>
  )
}
