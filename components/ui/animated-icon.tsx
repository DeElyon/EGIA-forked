'use client'

import React from 'react'
import * as Icons from 'lucide-react'

interface AnimatedIconProps {
  name: keyof typeof Icons
  className?: string
  size?: number
  animation?: 'bounce' | 'spin' | 'pulse' | 'ping' | 'wiggle'
}

export function AnimatedIcon({
  name,
  className = '',
  size = 20,
  animation = 'pulse',
}: AnimatedIconProps) {
  const LucideIcon = (Icons[name] as React.ElementType) || Icons.HelpCircle

  const animationClasses = {
    bounce: 'animate-bounce',
    spin: 'animate-spin',
    pulse: 'animate-pulse',
    ping: 'animate-ping',
    wiggle: 'hover:rotate-12 transition-transform duration-200',
  } satisfies Record<NonNullable<AnimatedIconProps['animation']>, string>
  const animClass = animationClasses[animation]

  return (
    <span className={`inline-flex items-center justify-center ${animClass}`}>
      <LucideIcon className={className} size={size} />
    </span>
  )
}
