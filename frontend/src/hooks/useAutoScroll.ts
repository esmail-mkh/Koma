import { useEffect, useRef } from 'react'

interface UseAutoScrollOptions {
  enabled: boolean
  isPlaying: boolean
  speedPxPerSec: number
  getContainer: () => HTMLDivElement | null
  onStop: () => void
  onReachEnd: () => void
}

export function useAutoScroll({
  enabled,
  isPlaying,
  speedPxPerSec,
  getContainer,
  onStop,
  onReachEnd,
}: UseAutoScrollOptions) {
  const accRef = useRef<number>(0)
  const lastTimeRef = useRef<number>(0)
  const rafRef = useRef<number | null>(null)
  const reachedEndRef = useRef<boolean>(false)

  const speedRef = useRef(speedPxPerSec)
  const getContainerRef = useRef(getContainer)
  const onStopRef = useRef(onStop)
  const onReachEndRef = useRef(onReachEnd)

  useEffect(() => {
    speedRef.current = speedPxPerSec
  }, [speedPxPerSec])

  useEffect(() => {
    getContainerRef.current = getContainer
  }, [getContainer])

  useEffect(() => {
    onStopRef.current = onStop
  }, [onStop])

  useEffect(() => {
    onReachEndRef.current = onReachEnd
  }, [onReachEnd])

  useEffect(() => {
    if (!enabled || !isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      accRef.current = 0
      lastTimeRef.current = 0
      reachedEndRef.current = false
      return
    }

    const container = getContainerRef.current()
    if (!container) return

    reachedEndRef.current = false
    accRef.current = 0
    lastTimeRef.current = performance.now()

    const TOUCH_SCROLL_SLOP_PX = 12
    let activeTouch: { id: number; startX: number; startY: number } | null = null

    const handleManualInterrupt = () => {
      onStopRef.current()
    }

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        activeTouch = null
        return
      }
      const touch = e.touches[0]
      activeTouch = {
        id: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
      }
    }

    const handleTouchMove = (e: TouchEvent) => {
      if (!activeTouch || e.touches.length !== 1) return
      const touch = Array.from(e.touches).find((t) => t.identifier === activeTouch?.id)
      if (!touch) return
      const dx = touch.clientX - activeTouch.startX
      const dy = touch.clientY - activeTouch.startY
      // Only stop auto-scroll on an actual touch drag/scroll, not a tap to toggle the HUD.
      if (Math.hypot(dx, dy) > TOUCH_SCROLL_SLOP_PX) {
        activeTouch = null
        onStopRef.current()
      }
    }

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 0) {
        activeTouch = null
        return
      }
      if (
        activeTouch &&
        Array.from(e.changedTouches).some((t) => t.identifier === activeTouch?.id)
      ) {
        activeTouch = null
      }
    }

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button === 1) {
        onStopRef.current()
        return
      }
      if (e.pointerType === 'mouse') {
        const rect = container.getBoundingClientRect()
        const relX = e.clientX - rect.left
        const isRtl = getComputedStyle(container).direction === 'rtl'
        const onScrollbar = isRtl
          ? relX >= 0 && relX < 18
          : relX > container.clientWidth - 18
        if (onScrollbar) {
          onStopRef.current()
        }
      }
    }

    container.addEventListener('wheel', handleManualInterrupt, { passive: true })
    container.addEventListener('touchstart', handleTouchStart, { passive: true })
    container.addEventListener('touchmove', handleTouchMove, { passive: true })
    container.addEventListener('touchend', handleTouchEnd, { passive: true })
    container.addEventListener('touchcancel', handleTouchEnd, { passive: true })
    container.addEventListener('pointerdown', handlePointerDown, { passive: true })

    const step = (now: number) => {
      const dt = Math.min(Math.max((now - lastTimeRef.current) / 1000, 0), 0.05)
      lastTimeRef.current = now

      const el = getContainerRef.current()
      if (!el) return

      const maxScroll = el.scrollHeight - el.clientHeight
      if (maxScroll <= 0 || el.scrollTop >= maxScroll - 1.5) {
        if (!reachedEndRef.current) {
          reachedEndRef.current = true
          onReachEndRef.current()
        }
        return
      }

      accRef.current += speedRef.current * dt
      const wholePx = Math.trunc(accRef.current)
      if (wholePx !== 0) {
        el.scrollTop = Math.min(maxScroll, el.scrollTop + wholePx)
        accRef.current -= wholePx
      }

      rafRef.current = requestAnimationFrame(step)
    }

    rafRef.current = requestAnimationFrame(step)

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      container.removeEventListener('wheel', handleManualInterrupt)
      container.removeEventListener('touchstart', handleTouchStart)
      container.removeEventListener('touchmove', handleTouchMove)
      container.removeEventListener('touchend', handleTouchEnd)
      container.removeEventListener('touchcancel', handleTouchEnd)
      container.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [enabled, isPlaying])
}
