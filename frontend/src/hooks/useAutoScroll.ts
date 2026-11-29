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

    const handleManualInterrupt = () => {
      onStopRef.current()
    }

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button === 1 || e.offsetX > container.clientWidth - 18) {
        onStopRef.current()
      }
    }

    container.addEventListener('wheel', handleManualInterrupt, { passive: true })
    container.addEventListener('touchstart', handleManualInterrupt, { passive: true })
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
      container.removeEventListener('touchstart', handleManualInterrupt)
      container.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [enabled, isPlaying])
}
