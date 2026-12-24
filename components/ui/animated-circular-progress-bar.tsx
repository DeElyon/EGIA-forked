'use client'

type AnimatedCircularProgressBarProps = {
  value: number
  max?: number
  gaugePrimaryColor?: string
  gaugeSecondaryColor?: string
  size?: number
  strokeWidth?: number
  label?: string
  className?: string
}

export function AnimatedCircularProgressBar({
  value,
  max = 100,
  gaugePrimaryColor = 'currentColor',
  gaugeSecondaryColor = 'rgb(226 232 240)',
  size = 112,
  strokeWidth = 9,
  label = 'Progress',
  className = '',
}: AnimatedCircularProgressBarProps) {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100
  const safeValue = Number.isFinite(value) ? Math.min(safeMax, Math.max(0, value)) : 0
  const progress = (safeValue / safeMax) * 100
  const radius = (100 - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={safeValue}
      className={`relative inline-grid shrink-0 place-items-center ${className}`}
      style={{ width: size, height: size }}
    >
      <svg aria-hidden="true" className="absolute inset-0 -rotate-90" viewBox="0 0 100 100">
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke={gaugeSecondaryColor}
          strokeWidth={strokeWidth}
        />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke={gaugePrimaryColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progress / 100)}
          className="transition-[stroke-dashoffset] duration-700 ease-out motion-reduce:transition-none"
        />
      </svg>
      <span aria-hidden="true" className="text-2xl font-black tracking-tight text-slate-900 tabular-nums">
        {Math.round(progress)}%
      </span>
    </div>
  )
}
