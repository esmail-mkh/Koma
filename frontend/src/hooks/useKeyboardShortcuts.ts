import { useEffect, useRef } from 'react'
import { ActiveModal, ReaderMode, ReadingDirection } from '../types/reader'

interface UseKeyboardShortcutsOptions {
  hasChapter: boolean
  readerMode: ReaderMode
  readingDirection: ReadingDirection
  activeModal: ActiveModal
  settingsOpen: boolean
  thumbnailsOpen: boolean
  isFullscreen: boolean
  onNextPage: () => void
  onPrevPage: () => void
  onScrollStep: (deltaY: number) => void
  onNextChapter: () => void
  onPrevChapter: () => void
  onToggleAutoScroll: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomReset: () => void
  onSetReaderMode: (mode: ReaderMode) => void
  onToggleBookmark: () => void
  onToggleSidebar: () => void
  onToggleLibrary: () => void
  onToggleThumbnails: () => void
  onToggleSettings: () => void
  onToggleFullscreen: () => void
  onOpenShortcuts: () => void
  onOpenFiles: () => void
  onOpenFolder: () => void
  onEscape: () => void
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable
}

export function useKeyboardShortcuts(opts: UseKeyboardShortcutsOptions) {
  const optsRef = useRef(opts)
  useEffect(() => {
    optsRef.current = opts
  })

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const current = optsRef.current
      if (e.key === 'Escape') {
        e.preventDefault()
        if (e.repeat) return
        if (
          isEditableTarget(e.target) &&
          current.activeModal === 'none' &&
          !current.settingsOpen &&
          !current.thumbnailsOpen &&
          !current.isFullscreen
        ) {
          ;(e.target as HTMLElement).blur()
          return
        }
        current.onEscape()
        return
      }

      if (e.key === 'F11') {
        e.preventDefault()
        current.onToggleFullscreen()
        return
      }

      if (isEditableTarget(e.target)) return

      // File open shortcuts
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        if (e.shiftKey) {
          current.onOpenFolder()
        } else {
          current.onOpenFiles()
        }
        return
      }

      // Skip other shortcuts if a modal is blocking the view
      if (current.activeModal !== 'none') return

      // Help shortcut (?)
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault()
        current.onOpenShortcuts()
        return
      }

      // Zoom shortcuts
      if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
        e.preventDefault()
        current.onZoomIn()
        return
      }
      if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
        e.preventDefault()
        current.onZoomOut()
        return
      }
      if (e.key === '0' || e.code === 'Numpad0') {
        if (!e.ctrlKey && !e.metaKey) {
          e.preventDefault()
          current.onZoomReset()
          return
        }
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return

      const lower = e.key.toLowerCase()

      if (lower === 'f') {
        e.preventDefault()
        current.onToggleFullscreen()
        return
      }
      if (lower === 'm') {
        e.preventDefault()
        current.onToggleSidebar()
        return
      }
      if (lower === 'l') {
        e.preventDefault()
        current.onToggleLibrary()
        return
      }
      if (lower === 'g') {
        e.preventDefault()
        current.onToggleSettings()
        return
      }
      if (lower === 't') {
        e.preventDefault()
        current.onToggleThumbnails()
        return
      }
      if (lower === 'b' && current.hasChapter) {
        e.preventDefault()
        current.onToggleBookmark()
        return
      }

      if (e.key === '1') {
        e.preventDefault()
        current.onSetReaderMode('webtoon')
        return
      }
      if (e.key === '2') {
        e.preventDefault()
        current.onSetReaderMode('single')
        return
      }
      if (e.key === '3') {
        e.preventDefault()
        current.onSetReaderMode('double')
        return
      }

      if (!current.hasChapter) return

      if (e.key === '[') {
        e.preventDefault()
        current.onPrevChapter()
        return
      }
      if (e.key === ']') {
        e.preventDefault()
        current.onNextChapter()
        return
      }

      if (e.code === 'Space') {
        e.preventDefault()
        if (current.readerMode === 'webtoon') {
          current.onToggleAutoScroll()
        } else if (e.shiftKey) {
          current.onPrevPage()
        } else {
          current.onNextPage()
        }
        return
      }

      // Directional navigation
      if (e.key === 'ArrowLeft' || lower === 'a') {
        e.preventDefault()
        if (current.readerMode === 'webtoon') {
          current.onPrevPage()
        } else if (current.readingDirection === 'rtl') {
          current.onNextPage()
        } else {
          current.onPrevPage()
        }
        return
      }

      if (e.key === 'ArrowRight' || lower === 'd') {
        e.preventDefault()
        if (current.readerMode === 'webtoon') {
          current.onNextPage()
        } else if (current.readingDirection === 'rtl') {
          current.onPrevPage()
        } else {
          current.onNextPage()
        }
        return
      }

      if (e.key === 'ArrowDown' || lower === 's') {
        e.preventDefault()
        if (current.readerMode === 'webtoon') {
          current.onScrollStep(220)
        } else {
          current.onNextPage()
        }
        return
      }

      if (e.key === 'ArrowUp' || lower === 'w') {
        e.preventDefault()
        if (current.readerMode === 'webtoon') {
          current.onScrollStep(-220)
        } else {
          current.onPrevPage()
        }
        return
      }

      if (e.key === 'PageDown') {
        e.preventDefault()
        if (current.readerMode === 'webtoon') {
          current.onScrollStep(640)
        } else {
          current.onNextPage()
        }
        return
      }

      if (e.key === 'PageUp') {
        e.preventDefault()
        if (current.readerMode === 'webtoon') {
          current.onScrollStep(-640)
        } else {
          current.onPrevPage()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])
}
