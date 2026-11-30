import React, { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useAnimatedMount } from '../hooks/useAnimatedMount'
import { interpolate, TranslationStrings } from '../i18n'
import { PageInfo } from '../types/reader'

interface ThumbnailDrawerProps {
  t: TranslationStrings
  isOpen: boolean
  pages: PageInfo[]
  currentPage: number
  onSelectPage: (pageIndex: number) => void
  onClose: () => void
}

export const ThumbnailDrawer: React.FC<ThumbnailDrawerProps> = ({
  t,
  isOpen,
  pages,
  currentPage,
  onSelectPage,
  onClose,
}) => {
  const itemRefs = useRef<Map<number, HTMLButtonElement>>(new Map())
  const { shouldRender, isEntered } = useAnimatedMount(
    isOpen && pages.length > 0,
    220,
  )

  useEffect(() => {
    if (!isOpen) return
    const activeEl = itemRefs.current.get(currentPage)
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
    }
  }, [isOpen, currentPage])

  if (!shouldRender || pages.length === 0) return null

  return (
    <div
      aria-hidden={!isOpen}
      className={`fixed inset-x-0 bottom-[calc(6.75rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-4xl px-3 transition-[transform,translate,scale,opacity] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] sm:bottom-[calc(5rem+env(safe-area-inset-bottom))] sm:px-4 ${
        isEntered
          ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
          : 'pointer-events-none translate-y-4 scale-[0.97] opacity-0'
      }`}
    >
      <div className="glass-panel rounded-2xl border border-[var(--border-strong)] p-3">
        <div className="mb-2 flex items-center justify-between px-1">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {t.thumbnails.title}
          </span>
          <button
            type="button"
            onClick={onClose}
            title={t.thumbnails.close}
            aria-label={t.thumbnails.close}
            className="ui-transition flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-90"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="scrollbar-thin flex gap-2.5 overflow-x-auto pb-1">
          {pages.map((page) => {
            const isActive = page.index === currentPage
            return (
              <button
                key={page.index}
                ref={(el) => {
                  if (el) itemRefs.current.set(page.index, el)
                  else itemRefs.current.delete(page.index)
                }}
                type="button"
                onClick={() => onSelectPage(page.index)}
                title={interpolate(t.thumbnails.pageLabel, { page: page.index + 1 })}
                className={`group ui-transition relative flex shrink-0 flex-col items-center gap-1 rounded-xl border p-1 active:scale-[0.97] ${
                  isActive
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-active)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="h-24 w-16 overflow-hidden rounded-lg bg-[var(--bg-canvas)]">
                  <img
                    src={page.url}
                    alt={page.name}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="h-full w-full object-cover transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
                  />
                </div>
                <span
                  dir="ltr"
                  className={`tabular-mono text-[10px] font-semibold ${
                    isActive
                      ? 'text-[var(--accent-primary)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {page.index + 1}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
