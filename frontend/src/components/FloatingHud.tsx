import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Columns2,
  LayoutGrid,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ScrollText,
} from 'lucide-react'
import { useAnimatedMount } from '../hooks/useAnimatedMount'
import { interpolate, TranslationStrings } from '../i18n'
import { pdfEngine } from '../pdf/pdfEngine'
import {
  FitMode,
  Language,
  PageInfo,
  ReaderMode,
  ReadingDirection,
} from '../types/reader'

interface FloatingHudProps {
  t: TranslationStrings
  language: Language
  isMobile?: boolean
  isFullscreen: boolean
  zenVisible: boolean
  isMobileViewport: boolean
  mobileHudHidden: boolean
  currentPage: number
  totalPages: number
  chapterId?: string
  sizeBytes?: number
  isPdf?: boolean
  pages?: PageInfo[]
  isBookmarked: boolean
  readerMode: ReaderMode
  readingDirection: ReadingDirection
  fitMode: FitMode
  zoom: number
  autoScrollPlaying: boolean
  autoScrollSpeed: number
  thumbnailsOpen: boolean
  canPrevChapter: boolean
  canNextChapter: boolean
  onSelectPage: (pageIndex: number) => void
  onPrevPage: () => void
  onNextPage: () => void
  onPrevChapter: () => void
  onNextChapter: () => void
  onToggleBookmark: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomReset: () => void
  onToggleAutoScroll: () => void
  onChangeAutoScrollSpeed: (speed: number) => void
  onToggleThumbnails: () => void
  onCycleReaderMode: () => void
  onToggleDirection: () => void
}

interface ScrubPreviewProps {
  t: TranslationStrings
  chapterId: string
  sizeBytes: number
  isPdf: boolean
  pages: PageInfo[]
  pageIndex: number
  totalPages: number
  percentX: number
}

const ScrubPreviewPopup: React.FC<ScrubPreviewProps> = ({
  t,
  chapterId,
  sizeBytes,
  isPdf,
  pages,
  pageIndex,
  totalPages,
  percentX,
}) => {
  const [pdfUrl, setPdfUrl] = useState('')
  const leaseRef = useRef<string | null>(null)

  useEffect(() => {
    if (!isPdf || !chapterId) {
      setPdfUrl('')
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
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
          setPdfUrl(res.url)
        })
        .catch(() => {})
    }, 70)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [isPdf, chapterId, sizeBytes, pageIndex])

  useEffect(() => {
    return () => {
      if (leaseRef.current) {
        pdfEngine.releasePageKey(leaseRef.current)
        leaseRef.current = null
      }
    }
  }, [])

  const src = isPdf ? pdfUrl : pages[pageIndex]?.url || ''
  const clampedPct = Math.max(20, Math.min(80, percentX))

  return (
    <div
      style={{ left: `${clampedPct}%` }}
      className="glass-panel pointer-events-none absolute bottom-11 z-50 flex w-24 -translate-x-1/2 flex-col items-center gap-1 rounded-xl border border-[var(--glass-border)] p-1.5 shadow-2xl"
    >
      <div className="h-28 w-full overflow-hidden rounded-lg bg-[var(--bg-subtle)]">
        {src ? (
          <img
            src={src}
            alt=""
            className="h-full w-full object-cover"
            draggable={false}
          />
        ) : (
          <div className="h-full w-full animate-pulse bg-[var(--bg-hover)]" />
        )}
      </div>
      <span dir="ltr" className="tabular-mono text-[10px] font-bold text-[var(--text-primary)]">
        {interpolate(t.hud.scrubPage, {
          page: pageIndex + 1,
          total: totalPages,
        })}
      </span>
    </div>
  )
}

const SPEED_PRESETS = [
  { label: '0.5×', speed: 70 },
  { label: '1×', speed: 140 },
  { label: '2×', speed: 280 },
  { label: '3×', speed: 420 },
]

export const FloatingHud: React.FC<FloatingHudProps> = ({
  t,
  language,
  isMobile = false,
  isFullscreen,
  zenVisible,
  isMobileViewport,
  mobileHudHidden,
  currentPage,
  totalPages,
  chapterId = '',
  sizeBytes = 0,
  isPdf = false,
  pages = [],
  isBookmarked,
  readerMode,
  readingDirection,
  fitMode,
  zoom,
  autoScrollPlaying,
  autoScrollSpeed,
  thumbnailsOpen,
  canPrevChapter,
  canNextChapter,
  onSelectPage,
  onPrevPage,
  onNextPage,
  onPrevChapter,
  onNextChapter,
  onToggleBookmark,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onToggleAutoScroll,
  onChangeAutoScrollSpeed,
  onToggleThumbnails,
  onCycleReaderMode,
  onToggleDirection,
}) => {
  const isRTL = language === 'fa'
  const hudWrapRef = useRef<HTMLDivElement>(null)
  const [hudAvailWidth, setHudAvailWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1200,
  )

  useEffect(() => {
    const el = hudWrapRef.current
    if (!el) return
    const syncWidth = () => {
      const w = el.clientWidth
      if (w > 0) {
        setHudAvailWidth((prev) => (prev === w ? prev : w))
      }
    }
    syncWidth()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(syncWidth)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const useCompactPill = isMobileViewport || hudAvailWidth < 680
  const isTouchCompact = isMobile && useCompactPill
  const showCompactExtraControls = hudAvailWidth >= 360
  const showDesktopModeLabel = hudAvailWidth >= 880
  const compactActionBtn = isTouchCompact
    ? 'h-8 w-8 min-[400px]:h-10 min-[400px]:w-10'
    : useCompactPill
      ? hudAvailWidth < 300
        ? 'h-7 w-6'
        : 'h-7 w-7'
      : 'h-8 w-8'
  const compactIconClass = useCompactPill && !isTouchCompact ? 'h-3.5 w-3.5' : 'h-4 w-4'
  const [jumpOpen, setJumpOpen] = useState(false)
  const [jumpValue, setJumpValue] = useState('')
  const [speedPopoverOpen, setSpeedPopoverOpen] = useState(false)
  const [scrubPage, setScrubPage] = useState<number | null>(null)
  const isScrubDraggingRef = useRef(false)
  const speedTriggerRef = useRef<HTMLDivElement>(null)
  const speedPanelRef = useRef<HTMLDivElement>(null)
  const jumpPopRef = useRef<HTMLDivElement>(null)
  const { shouldRender: jumpMounted, isEntered: jumpEntered } = useAnimatedMount(
    jumpOpen,
    170,
  )
  const { shouldRender: speedMounted, isEntered: speedEntered } = useAnimatedMount(
    speedPopoverOpen,
    170,
  )

  useEffect(() => {
    if (readerMode !== 'webtoon') {
      setSpeedPopoverOpen(false)
    }
  }, [readerMode])

  const hidden =
    (isFullscreen && !zenVisible) || (isMobileViewport && mobileHudHidden)

  useEffect(() => {
    if (!hidden) return
    setSpeedPopoverOpen(false)
    setJumpOpen(false)
    isScrubDraggingRef.current = false
    setScrubPage(null)
    const activeEl = document.activeElement
    if (
      activeEl instanceof HTMLElement &&
      hudWrapRef.current?.contains(activeEl)
    ) {
      activeEl.blur()
    }
  }, [hidden])

  useEffect(() => {
    if (!jumpOpen && !speedPopoverOpen) return
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setJumpOpen(false)
      setSpeedPopoverOpen(false)
    }
    window.addEventListener('keydown', handleEsc, { capture: true })
    return () => window.removeEventListener('keydown', handleEsc, { capture: true })
  }, [jumpOpen, speedPopoverOpen])

  useEffect(() => {
    if (!speedPopoverOpen && !jumpOpen) return
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node
      const insideSpeed =
        (speedTriggerRef.current?.contains(target) ?? false) ||
        (speedPanelRef.current?.contains(target) ?? false)
      if (!insideSpeed) {
        setSpeedPopoverOpen(false)
      }
      if (jumpPopRef.current && !jumpPopRef.current.contains(target)) {
        setJumpOpen(false)
      }
    }
    window.addEventListener('pointerdown', handleOutside)
    return () => window.removeEventListener('pointerdown', handleOutside)
  }, [speedPopoverOpen, jumpOpen])

  const submitJump = (e: React.FormEvent) => {
    e.preventDefault()
    const num = Number.parseInt(jumpValue, 10)
    if (!Number.isNaN(num) && totalPages > 0) {
      const clamped = Math.max(1, Math.min(totalPages, num)) - 1
      onSelectPage(clamped)
    }
    setJumpOpen(false)
    setJumpValue('')
  }

  const zoomText =
    fitMode === 'width'
      ? 'Fit W'
      : fitMode === 'height'
        ? 'Fit H'
        : fitMode === 'original'
          ? '100%'
          : `${Math.round(zoom)}%`

  const displayedPage = scrubPage !== null ? scrubPage : currentPage
  const ratio =
    totalPages > 1 ? Math.max(0, Math.min(1, displayedPage / (totalPages - 1))) : 0
  const scrubPercentX = isRTL ? 100 - ratio * 100 : ratio * 100

  const modeLabel =
    readerMode === 'webtoon'
      ? t.settings.modeWebtoon
      : readerMode === 'single'
        ? t.settings.modeSingle
        : t.settings.modeDouble

  const renderModeIcon =
    readerMode === 'webtoon' ? (
      <ScrollText className={compactIconClass} />
    ) : readerMode === 'single' ? (
      <BookOpen className={compactIconClass} />
    ) : (
      <Columns2 className={compactIconClass} />
    )

  const renderPageSlider = (widthClass: string) => (
    <div className={`relative flex items-center ${widthClass}`}>
      {scrubPage !== null && totalPages > 1 && (
        <ScrubPreviewPopup
          t={t}
          chapterId={chapterId}
          sizeBytes={sizeBytes}
          isPdf={isPdf}
          pages={pages}
          pageIndex={scrubPage}
          totalPages={totalPages}
          percentX={scrubPercentX}
        />
      )}
      <input
        type="range"
        min={1}
        max={Math.max(1, totalPages)}
        value={Math.min(totalPages, displayedPage + 1)}
        onPointerDown={(e) => {
          isScrubDraggingRef.current = true
          const next = Number(e.currentTarget.value) - 1
          setScrubPage(Math.max(0, Math.min(totalPages - 1, next)))
        }}
        onChange={(e) => {
          const next = Math.max(0, Math.min(totalPages - 1, Number(e.target.value) - 1))
          if (isScrubDraggingRef.current) {
            setScrubPage(next)
          } else {
            onSelectPage(next)
          }
        }}
        onPointerUp={() => {
          isScrubDraggingRef.current = false
          if (scrubPage !== null) {
            onSelectPage(scrubPage)
            setScrubPage(null)
          }
        }}
        onPointerCancel={() => {
          isScrubDraggingRef.current = false
          setScrubPage(null)
        }}
        onBlur={() => {
          if (isScrubDraggingRef.current && scrubPage !== null) {
            onSelectPage(scrubPage)
          }
          isScrubDraggingRef.current = false
          setScrubPage(null)
        }}
        aria-label={t.hud.jumpToPage}
        className="mr-slider w-full"
      />
    </div>
  )

  const jumpIndicator = (
    <div ref={jumpPopRef} className="relative shrink-0">
      <button
        type="button"
        dir="ltr"
        onClick={() => {
          setJumpValue(String(displayedPage + 1))
          setJumpOpen((v) => !v)
        }}
        title={t.hud.jumpToPage}
        className={`tabular-mono ui-transition rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] active:scale-95 ${
          isTouchCompact
            ? 'h-8 px-2.5 text-xs'
            : useCompactPill
              ? 'h-6 px-2 text-[11px]'
              : 'px-2.5 py-1 text-xs'
        }`}
      >
        {displayedPage + 1} / {totalPages}
      </button>

      {jumpMounted && (
        <form
          onSubmit={submitJump}
          className={`glass-panel absolute bottom-11 z-40 flex origin-bottom items-center gap-1.5 rounded-xl border border-[var(--glass-border)] p-2 transition-[transform,translate,scale,opacity] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isMobileViewport
              ? isRTL
                ? 'left-0'
                : 'right-0'
              : 'left-1/2 -translate-x-1/2'
          } ${
            jumpEntered
              ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
              : 'pointer-events-none translate-y-2 scale-95 opacity-0'
          }`}
        >
          <input
            type="number"
            min={1}
            max={totalPages}
            value={jumpValue}
            onChange={(e) => setJumpValue(e.target.value)}
            autoFocus
            className="tabular-mono w-16 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <button
            type="submit"
            className="ui-transition rounded-lg bg-[var(--accent-primary)] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)] active:scale-95"
          >
            {t.hud.go}
          </button>
        </form>
      )}
    </div>
  )

  const speedPopoverCard = speedMounted && readerMode === 'webtoon' && (
    <div
      ref={speedPanelRef}
      className={`glass-panel absolute z-40 origin-bottom rounded-xl border border-[var(--glass-border)] p-3 transition-[transform,translate,scale,opacity] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        useCompactPill
          ? 'inset-x-0 bottom-[calc(100%+0.625rem)] mx-auto w-72 max-w-full'
          : 'bottom-12 w-60 max-w-[calc(100vw-2rem)] ltr:right-0 rtl:left-0 lg:left-1/2 lg:ltr:right-auto lg:rtl:left-auto lg:-translate-x-1/2'
      } ${
        speedEntered
          ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
          : 'pointer-events-none translate-y-2 scale-95 opacity-0'
      }`}
    >
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-semibold text-[var(--text-primary)]">
          {t.hud.autoScrollSpeed}
        </span>
        <span className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)]">
          <span dir="ltr" className="tabular-mono">
            {Math.round(autoScrollSpeed)}
          </span>
          <span>{t.hud.pxPerSec}</span>
        </span>
      </div>
      <input
        type="range"
        min={20}
        max={600}
        step={10}
        value={autoScrollSpeed}
        onChange={(e) => onChangeAutoScrollSpeed(Number(e.target.value))}
        className="mr-slider w-full"
      />
      <div dir="ltr" className="mt-2.5 grid grid-cols-4 gap-1">
        {SPEED_PRESETS.map((preset) => {
          const active = Math.abs(autoScrollSpeed - preset.speed) < 15
          return (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChangeAutoScrollSpeed(preset.speed)}
              className={`tabular-mono ui-transition rounded-md py-1 text-[11px] font-semibold active:scale-95 ${
                active
                  ? 'bg-[var(--bg-active)] text-[var(--accent-primary)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {preset.label}
            </button>
          )
        })}
      </div>
    </div>
  )

  const autoScrollCluster = readerMode === 'webtoon' && (
    <div ref={speedTriggerRef} className="relative flex items-center gap-0.5 min-[400px]:gap-1">
      <button
        type="button"
        onClick={onToggleAutoScroll}
        title={autoScrollPlaying ? t.hud.autoScrollPause : t.hud.autoScrollPlay}
        aria-label={autoScrollPlaying ? t.hud.autoScrollPause : t.hud.autoScrollPlay}
        className={`ui-transition flex items-center justify-center rounded-lg text-xs font-semibold active:scale-95 ${
          useCompactPill ? compactActionBtn : 'h-8 px-2.5'
        } ${
          autoScrollPlaying
            ? 'bg-[var(--accent-primary)] text-white shadow-sm'
            : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
        }`}
      >
        {autoScrollPlaying ? (
          <Pause className={compactIconClass} />
        ) : (
          <Play className={compactIconClass} />
        )}
      </button>

      {(!useCompactPill || showCompactExtraControls) && (
        <button
          type="button"
          onClick={() => setSpeedPopoverOpen((v) => !v)}
          title={t.hud.autoScrollSpeed}
          dir="ltr"
          className={`tabular-mono ui-transition rounded-lg px-1.5 min-[400px]:px-2 text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 ${
            isTouchCompact
              ? 'inline-flex h-10 items-center'
              : useCompactPill
                ? 'inline-flex h-7 items-center'
                : 'h-8'
          }`}
        >
          {Math.round(autoScrollSpeed)}
        </button>
      )}

      {!useCompactPill && speedPopoverCard}
    </div>
  )

  const navBtnClass = `ui-transition flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 disabled:pointer-events-none disabled:opacity-30 ${compactActionBtn}`

  const desktopSliderWidth =
    hudAvailWidth >= 920 ? 'w-44' : hudAvailWidth >= 780 ? 'w-32' : 'w-24'

  return (
    <div
      ref={hudWrapRef}
      aria-hidden={hidden}
      inert={hidden || undefined}
      className={`pointer-events-none absolute inset-x-0 z-30 flex flex-col items-center transition-[transform,translate,opacity,visibility] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        useCompactPill && !isTouchCompact
          ? 'bottom-2 px-1.5 min-[400px]:bottom-3 min-[400px]:px-3'
          : 'bottom-[calc(0.75rem+var(--koma-safe-bottom))] px-2 min-[400px]:px-2.5 sm:bottom-[calc(1rem+var(--koma-safe-bottom))] sm:px-4'
      } ${
        hidden ? 'invisible translate-y-6 opacity-0' : 'visible translate-y-0 opacity-100'
      }`}
    >
      {useCompactPill ? (
        <div
          className={`relative isolate flex w-full flex-col border border-[var(--glass-border)] ${
            isTouchCompact
              ? 'max-w-md gap-1.5 rounded-2xl px-2 py-1.5 min-[400px]:px-3 min-[400px]:py-2'
              : 'max-w-sm gap-1 rounded-xl px-2 py-1.5 min-[400px]:px-2.5'
          } ${
            hidden ? 'pointer-events-none' : 'pointer-events-auto'
          }`}
        >
          <div
            aria-hidden="true"
            className="glass-panel pointer-events-none absolute inset-0 -z-10 rounded-[inherit]"
          />
          {speedPopoverCard}

          {/* Tier 1: Compact Scrubber + Page Jump */}
          <div className="flex items-center gap-1.5 min-[400px]:gap-2">
            {renderPageSlider('flex-1 min-w-0')}
            {jumpIndicator}
          </div>

          {/* Tier 2: Single-Row Action Controls */}
          <div className="flex flex-nowrap items-center justify-between gap-0.5">
            <div className="flex shrink-0 items-center">
              {showCompactExtraControls && (
                <button
                  type="button"
                  disabled={!canPrevChapter}
                  onClick={onPrevChapter}
                  title={t.hud.prevChapter}
                  aria-label={t.hud.prevChapter}
                  className={navBtnClass}
                >
                  {isRTL ? <ChevronsRight className={compactIconClass} /> : <ChevronsLeft className={compactIconClass} />}
                </button>
              )}
              <button
                type="button"
                disabled={currentPage <= 0 && !canPrevChapter}
                onClick={onPrevPage}
                title={t.hud.prevPage}
                aria-label={t.hud.prevPage}
                className={navBtnClass}
              >
                {isRTL ? <ChevronRight className={compactIconClass} /> : <ChevronLeft className={compactIconClass} />}
              </button>
            </div>

            <div className="flex shrink-0 items-center justify-center gap-0.5">
              {autoScrollCluster}

              <button
                type="button"
                onClick={onCycleReaderMode}
                title={`${t.hud.quickMode}: ${modeLabel}`}
                aria-label={`${t.hud.quickMode}: ${modeLabel}`}
                className={`ui-transition flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 ${compactActionBtn}`}
              >
                {renderModeIcon}
              </button>

              {readerMode !== 'webtoon' && (
                <button
                  type="button"
                  onClick={onToggleDirection}
                  title={t.hud.quickDirection}
                  aria-label={t.hud.quickDirection}
                  dir="ltr"
                  className={`tabular-mono ui-transition flex items-center justify-center rounded-lg px-1 text-[10px] font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 ${
                    isTouchCompact ? 'h-8 min-[400px]:h-10' : 'h-7'
                  }`}
                >
                  {readingDirection.toUpperCase()}
                </button>
              )}

              <button
                type="button"
                onClick={onToggleBookmark}
                title={isBookmarked ? t.hud.bookmarked : t.hud.bookmark}
                aria-label={isBookmarked ? t.hud.bookmarked : t.hud.bookmark}
                className={`ui-transition flex items-center justify-center rounded-lg active:scale-95 ${compactActionBtn} ${
                  isBookmarked
                    ? 'bg-amber-500/15 text-amber-400'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Bookmark
                  className={compactIconClass}
                  fill={isBookmarked ? 'currentColor' : 'none'}
                />
              </button>

              <button
                type="button"
                onClick={onToggleThumbnails}
                title={t.hud.thumbnails}
                aria-label={t.hud.thumbnails}
                className={`ui-transition flex items-center justify-center rounded-lg active:scale-95 ${compactActionBtn} ${
                  thumbnailsOpen
                    ? 'bg-[var(--bg-active)] text-[var(--accent-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <LayoutGrid className={compactIconClass} />
              </button>

              {(fitMode !== 'width' || Math.round(zoom) !== 100) && (
                <button
                  type="button"
                  onClick={onZoomReset}
                  title={t.hud.resetZoom}
                  aria-label={t.hud.resetZoom}
                  className={`ui-transition flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 ${compactActionBtn}`}
                >
                  <RotateCcw className={compactIconClass} />
                </button>
              )}
            </div>

            <div className="flex shrink-0 items-center">
              <button
                type="button"
                disabled={currentPage >= totalPages - 1 && !canNextChapter}
                onClick={onNextPage}
                title={t.hud.nextPage}
                aria-label={t.hud.nextPage}
                className={navBtnClass}
              >
                {isRTL ? <ChevronLeft className={compactIconClass} /> : <ChevronRight className={compactIconClass} />}
              </button>
              {showCompactExtraControls && (
                <button
                  type="button"
                  disabled={!canNextChapter}
                  onClick={onNextChapter}
                  title={t.hud.nextChapter}
                  aria-label={t.hud.nextChapter}
                  className={navBtnClass}
                >
                  {isRTL ? <ChevronsLeft className={compactIconClass} /> : <ChevronsRight className={compactIconClass} />}
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`relative isolate flex max-w-full flex-nowrap items-center justify-center rounded-2xl border border-[var(--glass-border)] ${
            hudAvailWidth >= 780 ? 'gap-1.5 px-3 py-2' : 'gap-1 px-2 py-1.5'
          } ${
            hidden ? 'pointer-events-none' : 'pointer-events-auto'
          }`}
        >
          <div
            aria-hidden="true"
            className="glass-panel pointer-events-none absolute inset-0 -z-10 rounded-[inherit]"
          />
          {/* Prev Chapter & Page */}
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              disabled={!canPrevChapter}
              onClick={onPrevChapter}
              title={t.hud.prevChapter}
              aria-label={t.hud.prevChapter}
              className={navBtnClass}
            >
              {isRTL ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
            </button>
            <button
              type="button"
              disabled={currentPage <= 0 && !canPrevChapter}
              onClick={onPrevPage}
              title={t.hud.prevPage}
              aria-label={t.hud.prevPage}
              className={navBtnClass}
            >
              {isRTL ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          </div>

          {/* Scrubber + Jump Popover */}
          <div className="flex shrink-0 items-center gap-2 px-0.5">
            {renderPageSlider(desktopSliderWidth)}
            {jumpIndicator}
          </div>

          {/* Next Page & Chapter */}
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              disabled={currentPage >= totalPages - 1 && !canNextChapter}
              onClick={onNextPage}
              title={t.hud.nextPage}
              aria-label={t.hud.nextPage}
              className={navBtnClass}
            >
              {isRTL ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            <button
              type="button"
              disabled={!canNextChapter}
              onClick={onNextChapter}
              title={t.hud.nextChapter}
              aria-label={t.hud.nextChapter}
              className={navBtnClass}
            >
              {isRTL ? <ChevronsLeft className="h-4 w-4" /> : <ChevronsRight className="h-4 w-4" />}
            </button>
          </div>

          <div className="mx-0.5 h-5 w-px shrink-0 bg-[var(--border-hairline)]" />

          {/* Desktop Quick Zoom Controls */}
          <div dir="ltr" className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={onZoomOut}
              title={t.hud.zoomOut}
              aria-label={t.hud.zoomOut}
              className="ui-transition flex h-8 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onZoomReset}
              title={t.hud.resetZoom}
              className="tabular-mono ui-transition min-w-[50px] rounded-lg px-1.5 py-1 text-center text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95"
            >
              {zoomText}
            </button>
            <button
              type="button"
              onClick={onZoomIn}
              title={t.hud.zoomIn}
              aria-label={t.hud.zoomIn}
              className="ui-transition flex h-8 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {readerMode === 'webtoon' && (
            <>
              <div className="mx-0.5 h-5 w-px shrink-0 bg-[var(--border-hairline)]" />
              {autoScrollCluster}
            </>
          )}

          <div className="mx-0.5 h-5 w-px shrink-0 bg-[var(--border-hairline)]" />

          <button
            type="button"
            onClick={onCycleReaderMode}
            title={`${t.hud.quickMode}: ${modeLabel}`}
            aria-label={`${t.hud.quickMode}: ${modeLabel}`}
            className={`ui-transition inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--bg-subtle)] text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-95 ${
              showDesktopModeLabel ? 'px-2' : 'w-8'
            }`}
          >
            {renderModeIcon}
            {showDesktopModeLabel && <span>{modeLabel}</span>}
          </button>

          {readerMode !== 'webtoon' && (
            <button
              type="button"
              onClick={onToggleDirection}
              title={t.hud.quickDirection}
              aria-label={t.hud.quickDirection}
              dir="ltr"
              className="tabular-mono ui-transition inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--bg-subtle)] px-2 text-[11px] font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95"
            >
              <ArrowLeftRight className="h-3 w-3" />
              <span>{readingDirection.toUpperCase()}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleBookmark}
            title={isBookmarked ? t.hud.bookmarked : t.hud.bookmark}
            aria-label={isBookmarked ? t.hud.bookmarked : t.hud.bookmark}
            className={`ui-transition flex h-8 w-8 shrink-0 items-center justify-center rounded-lg active:scale-95 ${
              isBookmarked
                ? 'bg-amber-500/15 text-amber-400'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Bookmark
              className="h-4 w-4"
              fill={isBookmarked ? 'currentColor' : 'none'}
            />
          </button>

          <button
            type="button"
            onClick={onToggleThumbnails}
            title={t.hud.thumbnails}
            aria-label={t.hud.thumbnails}
            className={`ui-transition flex h-8 w-8 shrink-0 items-center justify-center rounded-lg active:scale-95 ${
              thumbnailsOpen
                ? 'bg-[var(--bg-active)] text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  )
}
