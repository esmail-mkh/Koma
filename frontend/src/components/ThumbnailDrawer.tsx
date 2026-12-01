import React, { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useAnimatedMount } from '../hooks/useAnimatedMount'
import { interpolate, TranslationStrings } from '../i18n'
import { pdfEngine } from '../pdf/pdfEngine'
import { PageInfo } from '../types/reader'

interface ThumbnailDrawerProps {
  t: TranslationStrings
  isOpen: boolean
  chapterId?: string
  sizeBytes?: number
  isPdf?: boolean
  pages: PageInfo[]
  currentPage: number
  onSelectPage: (pageIndex: number) => void
  onClose: () => void
}

interface PdfThumbnailProps {
  chapterId: string
  sizeBytes: number
  pageIndex: number
  alt: string
  rootRef: React.RefObject<HTMLDivElement | null>
  eager: boolean
}

const PdfThumbnailImage: React.FC<PdfThumbnailProps> = React.memo(
  ({ chapterId, sizeBytes, pageIndex, alt, rootRef, eager }) => {
    const boxRef = useRef<HTMLDivElement>(null)
    const leaseRef = useRef<string | null>(null)
    const [inView, setInView] = useState(eager)
    const [src, setSrc] = useState('')

    useEffect(() => {
      const el = boxRef.current
      if (!el || typeof IntersectionObserver === 'undefined') {
        setInView(true)
        return
      }
      const observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0]
          if (entry) setInView(entry.isIntersecting)
        },
        {
          root: rootRef.current,
          rootMargin: '0px 260px',
          threshold: 0,
        },
      )
      observer.observe(el)
      return () => observer.disconnect()
    }, [rootRef, chapterId, pageIndex])

    useEffect(() => {
      if (!inView) {
        if (leaseRef.current) {
          pdfEngine.releasePageKey(leaseRef.current)
          leaseRef.current = null
        }
        setSrc('')
        return
      }
      let cancelled = false
      pdfEngine
        .acquirePageUrl(chapterId, sizeBytes, pageIndex, 160, 'thumb')
        .then((res) => {
          if (cancelled) {
            pdfEngine.releasePageKey(res.key)
            return
          }
          if (leaseRef.current && leaseRef.current !== res.key) {
            pdfEngine.releasePageKey(leaseRef.current)
          } else if (leaseRef.current === res.key) {
            pdfEngine.releasePageKey(res.key)
          }
          leaseRef.current = res.key
          setSrc(res.url)
        })
        .catch(() => {})

      return () => {
        cancelled = true
      }
    }, [inView, chapterId, sizeBytes, pageIndex])

    useEffect(() => {
      return () => {
        if (leaseRef.current) {
          pdfEngine.releasePageKey(leaseRef.current)
          leaseRef.current = null
        }
      }
    }, [])

    return (
      <div ref={boxRef} className="h-full w-full">
        {src ? (
          <img
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="h-full w-full object-cover transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
          />
        ) : (
          <div className="h-full w-full animate-pulse bg-[var(--bg-subtle)]" />
        )}
      </div>
    )
  },
)

export const ThumbnailDrawer: React.FC<ThumbnailDrawerProps> = ({
  t,
  isOpen,
  chapterId = '',
  sizeBytes = 0,
  isPdf = false,
  pages,
  currentPage,
  onSelectPage,
  onClose,
}) => {
  const stripRef = useRef<HTMLDivElement>(null)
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
      className={`absolute inset-x-0 bottom-[calc(7.75rem+var(--koma-safe-bottom))] z-30 mx-auto max-w-4xl px-3 transition-[transform,translate,scale,opacity] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] sm:bottom-[calc(5rem+var(--koma-safe-bottom))] sm:px-4 ${
        isEntered
          ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
          : 'pointer-events-none translate-y-4 scale-[0.97] opacity-0'
      }`}
    >
      <div className="glass-panel rounded-2xl border border-[var(--glass-border)] p-3">
        <div className="mb-2 flex items-center justify-between px-1">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {t.thumbnails.title}
          </span>
          <button
            type="button"
            onClick={onClose}
            title={t.thumbnails.close}
            aria-label={t.thumbnails.close}
            className="ui-transition flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-90"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div ref={stripRef} className="scrollbar-thin flex gap-2.5 overflow-x-auto pb-1">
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
                  {isPdf && chapterId ? (
                    <PdfThumbnailImage
                      chapterId={chapterId}
                      sizeBytes={sizeBytes}
                      pageIndex={page.index}
                      alt={page.name}
                      rootRef={stripRef}
                      eager={Math.abs(page.index - currentPage) <= 6}
                    />
                  ) : (
                    <img
                      src={page.url}
                      alt={page.name}
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      className="h-full w-full object-cover transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
                    />
                  )}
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
