import { useRef } from 'react'
import type { TouchEvent } from 'react'

const EDGE_MIN_INSET = 4
const EDGE_MAX_OFFSET = 96
const SWIPE_MOVE_THRESHOLD = 48
const SWIPE_END_THRESHOLD = 40
const VERTICAL_CANCEL_THRESHOLD = 34
const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, [role="button"], [role="slider"], [contenteditable]'
const DRAWER_FORM_SELECTOR = 'input, select, textarea, [role="slider"], [contenteditable]'

export interface EdgeSwipeOptions {
  enabled: boolean
  isRTL: boolean
  onOpenSidebar: () => void
  onOpenSettings: () => void
}

interface ActiveSwipe {
  id: number
  x: number
  y: number
  lastX: number
  lastY: number
  dir: 1 | -1
  triggered: boolean
  onTrigger: () => void
}

function getNormalizedScrollX(el: HTMLElement, maxScrollX: number): number {
  if (maxScrollX <= 0) return 0
  if (el.scrollLeft < 0) return maxScrollX + el.scrollLeft
  const dir = window.getComputedStyle(el).direction
  if (dir === 'rtl' && el.scrollLeft > maxScrollX) return maxScrollX
  return el.scrollLeft
}

function hasHorizontalScrollRoom(
  target: EventTarget | null,
  boundary: HTMLElement,
  direction: 1 | -1,
): boolean {
  let node: HTMLElement | null =
    target instanceof HTMLElement
      ? target
      : target instanceof Node
        ? target.parentElement
        : null

  while (node && node !== boundary) {
    const maxScrollX = node.scrollWidth - node.clientWidth
    if (maxScrollX > 4) {
      const style = window.getComputedStyle(node)
      if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
        const normX = getNormalizedScrollX(node, maxScrollX)
        if (direction === 1 && normX > 6) return true
        if (direction === -1 && maxScrollX - normX > 6) return true
      }
    }
    node = node.parentElement
  }
  return false
}

function resolveAction(
  edge: 'left' | 'right',
  isRTL: boolean,
  onOpenSidebar: () => void,
  onOpenSettings: () => void,
): () => void {
  if (edge === 'left') {
    return isRTL ? onOpenSettings : onOpenSidebar
  }
  return isRTL ? onOpenSidebar : onOpenSettings
}

function useHorizontalSwipeHandlers(
  moveThreshold: number,
  endThreshold: number,
  onStart: (
    event: TouchEvent<HTMLElement>,
  ) => Omit<ActiveSwipe, 'id' | 'x' | 'y' | 'lastX' | 'lastY' | 'triggered'> | null,
) {
  const start = useRef<ActiveSwipe | null>(null)

  return {
    onTouchStartCapture(event: TouchEvent<HTMLElement>) {
      start.current = null
      if (event.touches.length !== 1) return
      const config = onStart(event)
      if (!config) return
      const touch = event.touches[0]
      start.current = {
        id: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        lastX: touch.clientX,
        lastY: touch.clientY,
        dir: config.dir,
        triggered: false,
        onTrigger: config.onTrigger,
      }
    },
    onTouchMoveCapture(event: TouchEvent<HTMLElement>) {
      const gesture = start.current
      if (!gesture || gesture.triggered) return
      const touch = event.touches[0]
      if (!touch || event.touches.length !== 1 || touch.identifier !== gesture.id) {
        start.current = null
        return
      }
      gesture.lastX = touch.clientX
      gesture.lastY = touch.clientY
      const dx = touch.clientX - gesture.x
      const vertical = Math.abs(touch.clientY - gesture.y)
      if (vertical >= VERTICAL_CANCEL_THRESHOLD && vertical > Math.abs(dx) * 1.1) {
        start.current = null
        return
      }
      if (dx * gesture.dir >= moveThreshold && Math.abs(dx) >= vertical * 1.35) {
        gesture.triggered = true
        gesture.onTrigger()
      }
    },
    onTouchEndCapture(event: TouchEvent<HTMLElement>) {
      const gesture = start.current
      start.current = null
      if (!gesture || gesture.triggered || event.touches.length > 0) return
      const touch = event.changedTouches[0]
      if (!touch || touch.identifier !== gesture.id) return
      const delta = (touch.clientX - gesture.x) * gesture.dir
      const vertical = Math.abs(touch.clientY - gesture.y)
      if (delta >= endThreshold && delta >= vertical * 1.35) {
        gesture.onTrigger()
      }
    },
    onTouchCancelCapture(event: TouchEvent<HTMLElement>) {
      const gesture = start.current
      start.current = null
      if (!gesture || gesture.triggered) return
      const touch = Array.from(event.changedTouches).find(
        (t) => t.identifier === gesture.id,
      )
      const endX = touch ? touch.clientX : gesture.lastX
      const endY = touch ? touch.clientY : gesture.lastY
      const delta = (endX - gesture.x) * gesture.dir
      const vertical = Math.abs(endY - gesture.y)
      if (delta >= endThreshold && delta >= vertical * 1.25) {
        gesture.onTrigger()
      }
    },
  }
}

/**
 * Handles bidirectional Android edge swipes:
 * - Start edge (left in LTR, right in RTL) opens SidebarDrawer
 * - End edge (right in LTR, left in RTL) opens SettingsDrawer
 */
export function useSidebarSwipe({
  enabled,
  isRTL,
  onOpenSidebar,
  onOpenSettings,
}: EdgeSwipeOptions) {
  return useHorizontalSwipeHandlers(
    SWIPE_MOVE_THRESHOLD,
    SWIPE_END_THRESHOLD,
    (event) => {
      if (!enabled) return null
      if (
        event.target instanceof Element &&
        event.target.closest(INTERACTIVE_SELECTOR)
      ) {
        return null
      }
      const touch = event.touches[0]
      const bounds = event.currentTarget.getBoundingClientRect()
      const leftDist = touch.clientX - bounds.left
      const rightDist = bounds.right - touch.clientX
      const fromLeft = leftDist >= EDGE_MIN_INSET && leftDist <= EDGE_MAX_OFFSET
      const fromRight = rightDist >= EDGE_MIN_INSET && rightDist <= EDGE_MAX_OFFSET
      if (!fromLeft && !fromRight) return null

      const edge: 'left' | 'right' = fromLeft ? 'left' : 'right'
      const dir: 1 | -1 = fromLeft ? 1 : -1
      if (hasHorizontalScrollRoom(event.target, event.currentTarget, dir)) {
        return null
      }
      return {
        dir,
        onTrigger: resolveAction(edge, isRTL, onOpenSidebar, onOpenSettings),
      }
    },
  )
}

/**
 * Allows closing an open mobile drawer by swiping horizontally back toward its outer edge.
 */
export function useDrawerCloseSwipe(
  enabled: boolean,
  edge: 'left' | 'right',
  onClose: () => void,
) {
  const outwardDir: 1 | -1 = edge === 'left' ? -1 : 1
  return useHorizontalSwipeHandlers(40, 32, (event) => {
    if (!enabled) return null
    if (
      event.target instanceof Element &&
      event.target.closest(DRAWER_FORM_SELECTOR)
    ) {
      return null
    }
    return { dir: outwardDir, onTrigger: onClose }
  })
}
