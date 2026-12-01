import React, { useEffect, useRef, useState } from 'react'
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  LayoutGrid,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
} from 'lucide-react'
import { useAnimatedMount } from '../hooks/useAnimatedMount'
import { TranslationStrings } from '../i18n'
import { FitMode, Language, ReaderMode } from '../types/reader'

interface FloatingHudProps {
  t: TranslationStrings
  language: Language
  isFullscreen: boolean
  zenVisible: boolean
  isMobileViewport: boolean
  mobileHudHidden: boolean
  currentPage: number
  totalPages: number
  isBookmarked: boolean
  readerMode: ReaderMode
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
  isFullscreen,
  zenVisible,
  isMobileViewport,
  mobileHudHidden,
  currentPage,
  totalPages,
  isBookmarked,
  readerMode,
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
}) => {
  const isRTL = language === 'fa'
  const [jumpOpen, setJumpOpen] = useState(false)
  const [jumpValue, setJumpValue] = useState('')
  const [speedPopoverOpen, setSpeedPopoverOpen] = useState(false)
  const speedPopRef = useRef<HTMLDivElement>(null)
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
    if (!speedPopoverOpen && !jumpOpen) return
    const handleOutside = (e: PointerEvent) => {
      if (speedPopRef.current && !speedPopRef.current.contains(e.target as Node)) {
        setSpeedPopoverOpen(false)
      }
      if (jumpPopRef.current && !jumpPopRef.current.contains(e.target as Node)) {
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

  const hidden =
    (isFullscreen && !zenVisible) || (isMobileViewport && mobileHudHidden)

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 flex flex-col items-center px-2 transition-[transform,translate,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-4 ${
        hidden ? 'translate-y-6 opacity-0' : 'translate-y-0 opacity-100'
      }`}
    >
      <div
        className={`glass-panel pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-[var(--border-strong)] px-2 py-1.5 sm:gap-1.5 sm:px-3 sm:py-2 ${
          hidden ? 'pointer-events-none' : ''
        }`}
      >
        {/* Prev / Next Chapter & Page Controls */}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={!canPrevChapter}
            onClick={onPrevChapter}
            title={t.hud.prevChapter}
            aria-label={t.hud.prevChapter}
            className="ui-transition flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 disabled:pointer-events-none disabled:opacity-30"
          >
            {isRTL ? (
              <ChevronsRight className="h-4 w-4" />
            ) : (
              <ChevronsLeft className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            disabled={currentPage <= 0 && !canPrevChapter}
            onClick={onPrevPage}
            title={t.hud.prevPage}
            aria-label={t.hud.prevPage}
            className="ui-transition flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 disabled:pointer-events-none disabled:opacity-30"
          >
            {isRTL ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Scrubber + Page Indicator + Jump Popover */}
        <div className="flex items-center gap-2 px-0.5 sm:gap-2.5 sm:px-1">
          <input
            type="range"
            min={1}
            max={Math.max(1, totalPages)}
            value={Math.min(totalPages, currentPage + 1)}
            onChange={(e) => onSelectPage(Number(e.target.value) - 1)}
            aria-label={t.hud.jumpToPage}
            className="mr-slider w-20 min-[400px]:w-28 sm:w-44"
          />

          <div ref={jumpPopRef} className="relative">
            <button
              type="button"
              dir="ltr"
              onClick={() => {
                setJumpValue(String(currentPage + 1))
                setJumpOpen((v) => !v)
              }}
              title={t.hud.jumpToPage}
              className="tabular-mono ui-transition rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] active:scale-95"
            >
              {currentPage + 1} / {totalPages}
            </button>

            {jumpMounted && (
              <form
                onSubmit={submitJump}
                className={`glass-panel absolute bottom-11 left-1/2 z-40 flex -translate-x-1/2 origin-bottom items-center gap-1.5 rounded-xl border border-[var(--border-strong)] p-2 transition-[transform,translate,scale,opacity] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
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
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={currentPage >= totalPages - 1 && !canNextChapter}
            onClick={onNextPage}
            title={t.hud.nextPage}
            aria-label={t.hud.nextPage}
            className="ui-transition flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 disabled:pointer-events-none disabled:opacity-30"
          >
            {isRTL ? (
              <ChevronLeft className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            disabled={!canNextChapter}
            onClick={onNextChapter}
            title={t.hud.nextChapter}
            aria-label={t.hud.nextChapter}
            className="ui-transition flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 disabled:pointer-events-none disabled:opacity-30"
          >
            {isRTL ? (
              <ChevronsLeft className="h-4 w-4" />
            ) : (
              <ChevronsRight className="h-4 w-4" />
            )}
          </button>
        </div>

        <div className="mx-0.5 hidden h-5 w-px bg-[var(--border-hairline)] sm:block" />

        {/* Quick Zoom Controls */}
        <div dir="ltr" className="hidden items-center gap-0.5 sm:flex">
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
            className="tabular-mono ui-transition min-w-[52px] rounded-lg px-1.5 py-1 text-center text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95"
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

        {/* Auto-Scroll Play/Pause & Speed Popover (Webtoon mode) */}
        {readerMode === 'webtoon' && (
          <>
            <div className="mx-0.5 hidden h-5 w-px bg-[var(--border-hairline)] sm:block" />
            <div ref={speedPopRef} className="relative flex items-center gap-1">
              <button
                type="button"
                onClick={onToggleAutoScroll}
                title={autoScrollPlaying ? t.hud.autoScrollPause : t.hud.autoScrollPlay}
                aria-label={
                  autoScrollPlaying ? t.hud.autoScrollPause : t.hud.autoScrollPlay
                }
                className={`ui-transition flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold active:scale-95 ${
                  autoScrollPlaying
                    ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {autoScrollPlaying ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setSpeedPopoverOpen((v) => !v)}
                title={t.hud.autoScrollSpeed}
                dir="ltr"
                className="tabular-mono ui-transition h-8 rounded-lg px-2 text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95"
              >
                {Math.round(autoScrollSpeed)}
              </button>

              {speedMounted && (
                <div
                  className={`glass-panel absolute ltr:right-0 rtl:left-0 bottom-11 z-40 w-60 max-w-[calc(100vw-2rem)] origin-bottom rounded-xl border border-[var(--border-strong)] p-3 transition-[transform,translate,scale,opacity] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] sm:left-1/2 sm:ltr:right-auto sm:rtl:left-auto sm:-translate-x-1/2 ${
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
              )}
            </div>
          </>
        )}

        <div className="mx-0.5 hidden h-5 w-px bg-[var(--border-hairline)] sm:block" />

        {/* Bookmark & Thumbnails */}
        <button
          type="button"
          onClick={onToggleBookmark}
          title={isBookmarked ? t.hud.bookmarked : t.hud.bookmark}
          aria-label={isBookmarked ? t.hud.bookmarked : t.hud.bookmark}
          className={`ui-transition flex h-8 w-8 items-center justify-center rounded-lg active:scale-95 ${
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
          className={`ui-transition flex h-8 w-8 items-center justify-center rounded-lg active:scale-95 ${
            thumbnailsOpen
              ? 'bg-[var(--bg-active)] text-[var(--accent-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <LayoutGrid className="h-4 w-4" />
        </button>

        {fitMode !== 'width' && (
          <button
            type="button"
            onClick={onZoomReset}
            title={t.hud.resetZoom}
            aria-label={t.hud.resetZoom}
            className="ui-transition flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 sm:hidden"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}
