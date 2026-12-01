import { useRef } from 'react'
import type { TouchEvent } from 'react'

const EDGE_MIN_INSET = 18
const EDGE_MAX_OFFSET = 96
const MIN_SWIPE = 64

export function useSidebarSwipe(enabled: boolean, openSidebar: () => void) {
  const start = useRef<{ id: number; x: number; y: number; direction: number } | null>(null)

  return {
    onTouchStartCapture(event: TouchEvent<HTMLDivElement>) {
      start.current = null
      if (!enabled || event.touches.length !== 1) return
      if (
        event.target instanceof Element &&
        event.target.closest('button, a, input, select, textarea, [role="button"], [contenteditable]')
      ) {
        return
      }

      const touch = event.touches[0]
      const bounds = event.currentTarget.getBoundingClientRect()
      const leftDist = touch.clientX - bounds.left
      const rightDist = bounds.right - touch.clientX
      const fromLeft = leftDist >= EDGE_MIN_INSET && leftDist <= EDGE_MAX_OFFSET
      const fromRight = rightDist >= EDGE_MIN_INSET && rightDist <= EDGE_MAX_OFFSET
      if (fromLeft || fromRight) {
        start.current = { id: touch.identifier, x: touch.clientX, y: touch.clientY, direction: fromLeft ? 1 : -1 }
      }
    },
    onTouchMoveCapture(event: TouchEvent<HTMLDivElement>) {
      const gesture = start.current
      if (!gesture) return
      const touch = event.touches[0]
      if (!touch || event.touches.length !== 1 || touch.identifier !== gesture.id) {
        start.current = null
        return
      }
      const vertical = Math.abs(touch.clientY - gesture.y)
      if (vertical >= 20 && vertical >= Math.abs(touch.clientX - gesture.x)) {
        start.current = null
      }
    },
    onTouchEndCapture(event: TouchEvent<HTMLDivElement>) {
      const gesture = start.current
      start.current = null
      const touch = event.changedTouches[0]
      if (!enabled || !gesture || !touch || event.touches.length || touch.identifier !== gesture.id) return

      const inward = (touch.clientX - gesture.x) * gesture.direction
      if (inward >= MIN_SWIPE && inward >= Math.abs(touch.clientY - gesture.y) * 1.5) {
        openSidebar()
      }
    },
    onTouchCancelCapture() {
      start.current = null
    },
  }
}
