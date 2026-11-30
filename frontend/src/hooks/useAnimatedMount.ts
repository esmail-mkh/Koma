import { useEffect, useRef, useState } from 'react'

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export interface AnimatedMountState {
  shouldRender: boolean
  isEntered: boolean
}

/**
 * Delays unmounting until exit CSS transitions finish and defers entering
 * state by two animation frames so initial mount transitions play reliably.
 */
export function useAnimatedMount(
  isOpen: boolean,
  exitDurationMs = 240,
): AnimatedMountState {
  const [shouldRender, setShouldRender] = useState<boolean>(isOpen)
  const [isEntered, setIsEntered] = useState<boolean>(
    () => isOpen && prefersReducedMotion(),
  )
  const shouldRenderRef = useRef<boolean>(shouldRender)
  shouldRenderRef.current = shouldRender

  useEffect(() => {
    if (prefersReducedMotion()) {
      setShouldRender(isOpen)
      setIsEntered(isOpen)
      return
    }

    if (isOpen) {
      setShouldRender(true)
      return
    }

    setIsEntered(false)
    if (!shouldRenderRef.current) {
      return
    }

    const timer = window.setTimeout(() => {
      setShouldRender(false)
    }, exitDurationMs)

    return () => {
      window.clearTimeout(timer)
    }
  }, [isOpen, exitDurationMs])

  useEffect(() => {
    if (!isOpen || !shouldRender) return

    if (prefersReducedMotion()) {
      setIsEntered(true)
      return
    }

    let raf1 = 0
    let raf2 = 0

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setIsEntered(true)
      })
    })

    return () => {
      if (raf1) window.cancelAnimationFrame(raf1)
      if (raf2) window.cancelAnimationFrame(raf2)
    }
  }, [isOpen, shouldRender])

  return { shouldRender, isEntered }
}
