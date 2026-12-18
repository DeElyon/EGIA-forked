'use client'

import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'

type Point = { x: number; y: number }

export function useDraggableFab<T extends HTMLElement = HTMLElement>(storageKey: string, defaultPosition: (width: number, height: number) => Point) {
  const elementRef = useRef<T>(null)
  const positionRef = useRef<Point>({ x: 8, y: 8 })
  const pointerRef = useRef<{ id: number; x: number; y: number; origin: Point; moved: boolean } | null>(null)
  const suppressClickRef = useRef(false)
  const [position, setPosition] = useState<Point | null>(null)
  const [dragging, setDragging] = useState(false)

  const clamp = useCallback((point: Point) => {
    const element = elementRef.current
    const width = element?.offsetWidth ?? 52
    const height = element?.offsetHeight ?? 52
    return {
      x: Math.min(Math.max(8, point.x), Math.max(8, window.innerWidth - width - 8)),
      y: Math.min(Math.max(8, point.y), Math.max(8, window.innerHeight - height - 8)),
    }
  }, [])

  const commit = useCallback((point: Point) => {
    const next = clamp(point)
    positionRef.current = next
    setPosition(next)
    return next
  }, [clamp])

  useEffect(() => {
    let saved: Point | null = null
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed === 'object' && parsed !== null && 'x' in parsed && 'y' in parsed &&
          typeof parsed.x === 'number' && Number.isFinite(parsed.x) && typeof parsed.y === 'number' && Number.isFinite(parsed.y)) {
          saved = { x: parsed.x, y: parsed.y }
        }
      }
    } catch { /* Ignore unavailable storage or malformed saved positions. */ }
    const initial = saved ?? defaultPosition(window.innerWidth, window.innerHeight)
    commit(initial)

    const reClamp = () => commit(positionRef.current)
    window.addEventListener('resize', reClamp)
    window.addEventListener('orientationchange', reClamp)
    return () => {
      window.removeEventListener('resize', reClamp)
      window.removeEventListener('orientationchange', reClamp)
    }
  }, [commit, defaultPosition, storageKey])

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    const current = positionRef.current
    pointerRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, origin: current, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const pointer = pointerRef.current
    if (!pointer || pointer.id !== event.pointerId) return
    const dx = event.clientX - pointer.x
    const dy = event.clientY - pointer.y
    if (!pointer.moved && Math.hypot(dx, dy) < 6) return
    if (!pointer.moved) {
      pointer.moved = true
      setDragging(true)
    }
    commit({ x: pointer.origin.x + dx, y: pointer.origin.y + dy })
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    const pointer = pointerRef.current
    if (!pointer || pointer.id !== event.pointerId) return
    if (pointer.moved) {
      try { localStorage.setItem(storageKey, JSON.stringify(positionRef.current)) } catch { /* Storage is optional. */ }
      suppressClickRef.current = true
      window.setTimeout(() => { suppressClickRef.current = false }, 0)
    }
    pointerRef.current = null
    setDragging(false)
  }

  const onClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (!suppressClickRef.current) return
    event.preventDefault()
    event.stopPropagation()
    suppressClickRef.current = false
  }

  return {
    ref: elementRef,
    style: {
      visibility: position ? ('visible' as const) : ('hidden' as const),
      ...(position ? { transform: `translate3d(${position.x}px, ${position.y}px, 0)` } : {}),
    },
    className: dragging ? 'is-dragging' : '',
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onClickCapture },
  }
}
