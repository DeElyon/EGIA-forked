import { Children, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

type AnimatedListProps = {
  children: ReactNode
  className?: string
  itemClassName?: string
  limit?: number
}

export function AnimatedList({ children, className, itemClassName, limit }: AnimatedListProps) {
  const items = Children.toArray(children)
  const visibleItems = typeof limit === 'number' ? items.slice(0, Math.max(0, limit)) : items

  return (
    <div role="list" className={cn('space-y-3', className)}>
      {visibleItems.map((child, index) => (
        <div
          role="listitem"
          key={index}
          className={cn('animated-list-item', itemClassName)}
          style={{ '--animated-list-index': Math.min(index, 6) } as CSSProperties}
        >
          {child}
        </div>
      ))}
    </div>
  )
}
