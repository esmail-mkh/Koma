import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Battery,
  BatteryCharging,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  Loader2,
  RotateCcw,
} from 'lucide-react'
import { interpolate, TranslationStrings } from '../i18n'
import {
  AndroidBatteryInfo,
  ChapterContent,
  ImageFilters,
  PageInfo,
  ReaderSettings,
} from '../types/reader'
import { pdfEngine } from '../pdf/pdfEngine'

export interface ReaderViewportHandle {
  scrollToPage: (pageIndex: number, behavior?: ScrollBehavior) => void
  scrollStep: (deltaY: number) => void
  getScrollContainer: () => HTMLDivElement | null
  stepSpread: (delta: -1 | 1) => number
}

interface ReaderViewportProps {
  t: TranslationStrings
  chapterContent: ChapterContent
  settings: ReaderSettings
  currentPage: number
  coverOffset: boolean
  isLoadingChapter: boolean
  isMobileViewport: boolean
  hasOverlayHeader?: boolean
  isAndroid?: boolean
  batteryInfo?: AndroidBatteryInfo | null
  immersiveStatusVisible?: boolean
  canPrevChapter: boolean
  canNextChapter: boolean
  onPageChange: (pageIndex: number, scrollRatio: number) => void
  onZoomDelta: (deltaPercent: number) => void
  onZoomSet: (zoomPercent: number) => void
  onZoomReset: () => void
  onPrevChapter: () => void
  onNextChapter: () => void
  onMiddleClickArea: () => void
}

interface BasePageRenderProps {
  page: PageInfo
  filterStyle: string
  warmth: number
  className?: string
  wrapperClassName?: string
  style?: React.CSSProperties
  showPageBadge: boolean
  retryLabel: string
  failedLabel: string
  onDimensions?: (index: number, w: number, h: number) => void
  onStatusChange?: (index: number, status: 'loading' | 'loaded' | 'error') => void
  eager?: boolean
}

interface PageSurfaceProps extends BasePageRenderProps {
  imgSrc: string
  imgSrcs?: string[]
  status: 'loading' | 'loaded' | 'error'
  onRetry: () => void
  onImgLoad: (img?: HTMLImageElement) => void
  onImgError: () => void
  wrapperRef?: React.Ref<HTMLDivElement>
}

const PageSurface: React.FC<PageSurfaceProps> = ({
  page,
  imgSrc,
  imgSrcs,
  status,
  filterStyle,
  warmth,
  className = '',
  wrapperClassName,
  style,
  showPageBadge,
  retryLabel,
  failedLabel,
  eager = false,
  onRetry,
  onImgLoad,
  onImgError,
  wrapperRef,
}) => {
  const imgRef = useRef<HTMLImageElement>(null)
  const sliceImgsRef = useRef<Array<HTMLImageElement | null>>([])
  const loadedSlicesRef = useRef<Set<number>>(new Set())
  const onImgLoadRef = useRef(onImgLoad)
  onImgLoadRef.current = onImgLoad

  const srcs = imgSrcs && imgSrcs.length > 0 ? imgSrcs : imgSrc ? [imgSrc] : []
  const srcsKey = srcs.join('|')
  const isTiled = srcs.length > 1

  useEffect(() => {
    loadedSlicesRef.current.clear()
  }, [srcsKey])

  useEffect(() => {
    if (srcs.length === 0 || status !== 'loading') return
    if (!isTiled) {
      const img = imgRef.current
      if (img && img.complete && img.naturalWidth > 0) {
        onImgLoadRef.current(img)
      }
      return
    }
    for (let i = 0; i < srcs.length; i++) {
      const img = sliceImgsRef.current[i]
      if (img && img.complete && img.naturalWidth > 0) {
        loadedSlicesRef.current.add(i)
      }
    }
    if (loadedSlicesRef.current.size >= srcs.length) {
      onImgLoadRef.current()
    }
  }, [srcsKey, srcs.length, isTiled, status])

  const placeholderAspect =
    page.width > 0 && page.height > 0 ? `${page.width} / ${page.height}` : '5 / 7'

  return (
    <div
      ref={wrapperRef}
      className={wrapperClassName ?? 'relative flex items-center justify-center'}
    >
      {status === 'loading' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[var(--bg-subtle)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--text-muted)] opacity-60" />
        </div>
      )}

      {status === 'error' ? (
        <div className="flex min-h-[280px] w-full flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-6 text-center">
          <ImageOff className="h-7 w-7 text-[var(--text-muted)]" />
          <p className="text-xs text-[var(--text-muted)]">{failedLabel}</p>
          <button
            type="button"
            onClick={onRetry}
            className="ui-transition inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated-solid)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{retryLabel}</span>
          </button>
        </div>
      ) : isTiled ? (
        <div
          className={`flex flex-col select-none ${className}`}
          style={{
            ...style,
            overflow: style?.maxHeight ? 'hidden' : undefined,
            aspectRatio: style?.maxHeight && page.width > 0 && page.height > 0 ? `${page.width} / ${page.height}` : undefined,
            filter: filterStyle || undefined,
          }}
        >
          {srcs.map((src, idx) => (
            <img
              key={`${src}-${idx}`}
              ref={(el) => {
                sliceImgsRef.current[idx] = el
              }}
              src={src}
              alt={idx === 0 ? page.name || `Page ${page.index + 1}` : ''}
              decoding="async"
              loading={eager ? 'eager' : 'lazy'}
              draggable={false}
              onLoad={() => {
                loadedSlicesRef.current.add(idx)
                if (loadedSlicesRef.current.size >= srcs.length) {
                  onImgLoad()
                }
              }}
              onError={onImgError}
              className="block w-full select-none"
              style={{
                display: 'block',
                width: '100%',
                height: 'auto',
                margin: 0,
                padding: 0,
              }}
            />
          ))}
        </div>
      ) : srcs.length === 1 ? (
        <img
          ref={imgRef}
          src={srcs[0]}
          alt={page.name || `Page ${page.index + 1}`}
          decoding="async"
          loading={eager ? 'eager' : 'lazy'}
          draggable={false}
          onLoad={(e) => onImgLoad(e.currentTarget)}
          onError={onImgError}
          className={`block select-none ${className}`}
          style={{
            display: 'block',
            verticalAlign: 'top',
            margin: 0,
            padding: 0,
            ...style,
            filter: filterStyle || undefined,
          }}
        />
      ) : (
        <div
          className={`block select-none ${className}`}
          style={{
            width: style?.width === 'auto' ? undefined : style?.width ?? '100%',
            maxWidth: style?.maxWidth,
            height: style?.height === 'auto' ? undefined : style?.height,
            maxHeight: style?.maxHeight,
            minWidth:
              style?.width === 'auto'
                ? 'min(420px, 78vw)'
                : undefined,
            aspectRatio: placeholderAspect,
          }}
        />
      )}

      {warmth > 0 && status === 'loaded' && (
        <div
          className="pointer-events-none absolute inset-0 mix-blend-multiply"
          style={{
            backgroundColor: `rgba(255, 198, 112, ${Math.min(0.42, warmth * 0.0045)})`,
          }}
        />
      )}

      {showPageBadge && status === 'loaded' && (
        <span
          dir="ltr"
          className="tabular-mono pointer-events-none absolute bottom-2.5 right-2.5 rounded-md bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white/90 backdrop-blur-xs"
        >
          {page.index + 1}
        </span>
      )}
    </div>
  )
}

const PageImage: React.FC<BasePageRenderProps> = React.memo(
  ({ onDimensions, onStatusChange, page, ...rest }) => {
    const [retryCount, setRetryCount] = useState(0)
    const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading')
    const prevUrlRef = useRef<string>(page.url)

    useEffect(() => {
      if (prevUrlRef.current === page.url) return
      prevUrlRef.current = page.url
      setRetryCount(0)
      setStatus('loading')
      onStatusChange?.(page.index, 'loading')
    }, [page.url, page.index, onStatusChange])

    const imgSrc = useMemo(() => {
      if (!page.url || retryCount === 0) return page.url
      const sep = page.url.includes('?') ? '&' : '?'
      return `${page.url}${sep}retry=${retryCount}`
    }, [page.url, retryCount])

    return (
      <PageSurface
        {...rest}
        page={page}
        imgSrc={imgSrc}
        status={status}
        onRetry={() => {
          setStatus('loading')
          onStatusChange?.(page.index, 'loading')
          setRetryCount((c) => c + 1)
        }}
        onImgLoad={(img) => {
          setStatus('loaded')
          onStatusChange?.(page.index, 'loaded')
          if (onDimensions && img && img.naturalWidth > 0 && img.naturalHeight > 0) {
            onDimensions(page.index, img.naturalWidth, img.naturalHeight)
          }
        }}
        onImgError={() => {
          setStatus('error')
          onStatusChange?.(page.index, 'error')
        }}
      />
    )
  },
)

interface PdfPageImageProps extends BasePageRenderProps {
  chapterId: string
  sizeBytes: number
  targetWidthPx: number
  lazyObserve?: boolean
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>
}

const PdfPageImage: React.FC<PdfPageImageProps> = React.memo(
  ({
    chapterId,
    sizeBytes,
    targetWidthPx,
    lazyObserve = false,
    scrollContainerRef,
    eager = false,
    onDimensions,
    onStatusChange,
    page,
    ...rest
  }) => {
    const wrapperRef = useRef<HTMLDivElement>(null)
    const [inRange, setInRange] = useState<boolean>(!lazyObserve || eager)
    const [debouncedWidth, setDebouncedWidth] = useState<number>(targetWidthPx)
    const [imgSrcs, setImgSrcs] = useState<string[]>([])
    const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading')
    const [retryCount, setRetryCount] = useState(0)

    const activeLeaseRef = useRef<string | null>(null)
    const pendingReleaseRef = useRef<string | null>(null)
    const hasRenderedRef = useRef<boolean>(false)

    const releaseAllLeases = useCallback(() => {
      if (pendingReleaseRef.current) {
        pdfEngine.releasePageKey(pendingReleaseRef.current)
        pendingReleaseRef.current = null
      }
      if (activeLeaseRef.current) {
        pdfEngine.releasePageKey(activeLeaseRef.current)
        activeLeaseRef.current = null
      }
    }, [])

    useEffect(() => {
      return () => {
        releaseAllLeases()
      }
    }, [releaseAllLeases])

    useEffect(() => {
      if (!lazyObserve) {
        setInRange(true)
        return
      }
      const el = wrapperRef.current
      if (!el || typeof IntersectionObserver === 'undefined') {
        setInRange(true)
        return
      }
      const observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0]
          if (entry) {
            setInRange(entry.isIntersecting)
          }
        },
        {
          root: scrollContainerRef?.current ?? null,
          rootMargin: '160% 0px',
          threshold: 0,
        },
      )
      observer.observe(el)
      return () => observer.disconnect()
    }, [lazyObserve, scrollContainerRef, chapterId, page.index])

    useEffect(() => {
      if (!hasRenderedRef.current) {
        setDebouncedWidth(targetWidthPx)
        return
      }
      const timer = window.setTimeout(() => {
        setDebouncedWidth(targetWidthPx)
      }, 140)
      return () => window.clearTimeout(timer)
    }, [targetWidthPx])

    useEffect(() => {
      if (!inRange) {
        releaseAllLeases()
        hasRenderedRef.current = false
        setImgSrcs([])
        setStatus('loading')
        onStatusChange?.(page.index, 'loading')
        return
      }

      let cancelled = false
      if (!hasRenderedRef.current) {
        setStatus('loading')
        onStatusChange?.(page.index, 'loading')
      }

      pdfEngine
        .acquirePageUrl(chapterId, sizeBytes, page.index, debouncedWidth, 'page')
        .then((res) => {
          if (cancelled) {
            pdfEngine.releasePageKey(res.key)
            return
          }
          onDimensions?.(page.index, res.width, res.height)
          hasRenderedRef.current = true
          const nextUrls = res.urls && res.urls.length > 0 ? res.urls : res.url ? [res.url] : []
          if (activeLeaseRef.current === res.key) {
            pdfEngine.releasePageKey(res.key)
            setImgSrcs((prev) =>
              prev.length === nextUrls.length && prev.every((u, i) => u === nextUrls[i])
                ? prev
                : nextUrls,
            )
            return
          }
          if (pendingReleaseRef.current) {
            pdfEngine.releasePageKey(pendingReleaseRef.current)
            pendingReleaseRef.current = null
          }
          if (activeLeaseRef.current) {
            pendingReleaseRef.current = activeLeaseRef.current
          }
          activeLeaseRef.current = res.key
          setImgSrcs(nextUrls)
        })
        .catch(() => {
          if (cancelled) return
          if (!hasRenderedRef.current) {
            setStatus('error')
            onStatusChange?.(page.index, 'error')
          }
        })

      return () => {
        cancelled = true
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [inRange, chapterId, sizeBytes, page.index, debouncedWidth, retryCount])

    return (
      <PageSurface
        {...rest}
        wrapperRef={wrapperRef}
        page={page}
        imgSrc={imgSrcs[0] ?? ''}
        imgSrcs={imgSrcs}
        status={status}
        eager={eager || !lazyObserve}
        onRetry={() => {
          hasRenderedRef.current = false
          setStatus('loading')
          onStatusChange?.(page.index, 'loading')
          setRetryCount((c) => c + 1)
        }}
        onImgLoad={() => {
          if (pendingReleaseRef.current) {
            pdfEngine.releasePageKey(pendingReleaseRef.current)
            pendingReleaseRef.current = null
          }
          setStatus('loaded')
          onStatusChange?.(page.index, 'loaded')
        }}
        onImgError={() => {
          setStatus('error')
          onStatusChange?.(page.index, 'error')
        }}
      />
    )
  },
)

function pdfPtToCssPx(pt: number): number {
  return pt > 0 ? Math.round(pt * (96 / 72)) : 0
}

function getEffectiveDpr(): number {
  return Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2.5)
}

function buildCssFilter(filters: ImageFilters): string {
  const parts: string[] = []
  if (filters.brightness !== 100) parts.push(`brightness(${filters.brightness}%)`)
  if (filters.contrast !== 100) parts.push(`contrast(${filters.contrast}%)`)
  if (filters.warmth > 0) parts.push(`sepia(${Math.round(filters.warmth * 0.5)}%)`)
  if (filters.grayscale) parts.push('grayscale(100%)')
  if (filters.invert) parts.push('invert(100%)')
  return parts.join(' ')
}

function buildDoubleSpreads(
  pages: PageInfo[],
  dimsMap: Record<number, { width: number; height: number }>,
  coverOffset: boolean,
): number[][] {
  const spreads: number[][] = []
  let i = 0

  const isWide = (p: PageInfo) => {
    const dims = dimsMap[p.index]
    const w = dims?.width || p.width
    const h = dims?.height || p.height
    return w > 0 && h > 0 && w > h * 1.15
  }

  if (coverOffset && pages.length > 0) {
    spreads.push([0])
    i = 1
  }

  while (i < pages.length) {
    const first = pages[i]
    if (isWide(first) || i + 1 >= pages.length) {
      spreads.push([i])
      i += 1
      continue
    }
    const second = pages[i + 1]
    if (isWide(second)) {
      spreads.push([i])
      i += 1
      continue
    }
    spreads.push([i, i + 1])
    i += 2
  }

  return spreads
}

interface ScrollAnchor {
  atTop: boolean
  atBottom: boolean
  pageIndex: number
  withinPageRatio: number
  centerXRatio: number
}

const DEFAULT_SCROLL_ANCHOR: ScrollAnchor = {
  atTop: true,
  atBottom: false,
  pageIndex: 0,
  withinPageRatio: 0,
  centerXRatio: 0.5,
}

/** Find the page index containing `focalY`, or the closest page edge when in a gap. */
function findPageIndexAtY(
  pageEls: Map<number, HTMLDivElement>,
  pageCount: number,
  focalY: number,
): number {
  let bestIdx = 0
  let bestDist = Infinity

  for (let i = 0; i < pageCount; i++) {
    const el = pageEls.get(i)
    if (!el) continue
    const top = el.offsetTop
    const bottom = top + el.offsetHeight
    if (focalY >= top && focalY <= bottom) {
      return i
    }
    const dist = Math.min(Math.abs(focalY - top), Math.abs(focalY - bottom))
    if (dist < bestDist) {
      bestDist = dist
      bestIdx = i
    }
  }

  return bestIdx
}

/** Capture the viewport's vertical page-relative focal point and horizontal center ratio. */
function computeScrollAnchor(
  container: HTMLDivElement,
  pageEls: Map<number, HTMLDivElement>,
  pageCount: number,
  isRTL: boolean,
  scrollTopOverride?: number,
): ScrollAnchor {
  const scrollTop = scrollTopOverride ?? container.scrollTop
  const clientHeight = container.clientHeight
  const scrollHeight = container.scrollHeight
  const maxScrollY = Math.max(0, scrollHeight - clientHeight)
  const atTop = scrollTop <= 2
  const atBottom = scrollHeight > clientHeight + 4 && maxScrollY - scrollTop <= 2

  const focalY = scrollTop + clientHeight * 0.5
  const pageIndex = findPageIndexAtY(pageEls, pageCount, focalY)
  const pageEl = pageEls.get(pageIndex)
  const withinPageRatio = pageEl
    ? Math.max(
        0,
        Math.min(1, (focalY - pageEl.offsetTop) / Math.max(1, pageEl.offsetHeight)),
      )
    : 0

  const maxScrollX = Math.max(0, container.scrollWidth - container.clientWidth)
  // Chromium reports negative scrollLeft values from the right edge in RTL containers.
  const normalizedScrollLeft =
    isRTL && maxScrollX > 0 && container.scrollLeft <= 0
      ? maxScrollX + container.scrollLeft
      : container.scrollLeft
  const centerXRatio = Math.max(
    0,
    Math.min(
      1,
      (normalizedScrollLeft + container.clientWidth * 0.5) /
        Math.max(1, container.scrollWidth),
    ),
  )

  return {
    atTop,
    atBottom,
    pageIndex,
    withinPageRatio,
    centerXRatio,
  }
}

export const ReaderViewport = forwardRef<ReaderViewportHandle, ReaderViewportProps>(
  (
    {
      t,
      chapterContent,
      settings,
      currentPage,
      coverOffset,
      isLoadingChapter,
      isMobileViewport,
      hasOverlayHeader = isMobileViewport,
      isAndroid = false,
      batteryInfo = null,
      immersiveStatusVisible = false,
      canPrevChapter,
      canNextChapter,
      onPageChange,
      onZoomDelta,
      onZoomSet,
      onZoomReset,
      onPrevChapter,
      onNextChapter,
      onMiddleClickArea,
    },
    ref,
  ) => {
    const isRTL = settings.language === 'fa'
    const isPdf = chapterContent.chapter.sourceType === 'pdf'
    const pages = chapterContent.pages
    const containerRef = useRef<HTMLDivElement>(null)
    const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map())
    const programmaticUntilRef = useRef<number>(0)
    const isRestoringZoomRef = useRef<boolean>(false)
    const scrollAnchorRef = useRef<ScrollAnchor>({ ...DEFAULT_SCROLL_ANCHOR })
    const scrollRafRef = useRef<number | null>(null)
    const restoreRafRef = useRef<number | null>(null)
    const restoredKeyRef = useRef<string>('')
    const lastRestoredChapterRef = useRef<string>('')
    const prevLayoutContextRef = useRef<{
      chId: string
      readerMode: ReaderSettings['readerMode']
      layoutKey: string
    } | null>(null)
    const prevPagedContextRef = useRef<{
      chId: string
      readerMode: ReaderSettings['readerMode']
      zoomKey: string
    } | null>(null)
    const pagedAnchorRef = useRef<{
      centerXRatio: number
      centerYRatio: number
    } | null>(null)
    const currentPageRef = useRef<number>(currentPage)
    currentPageRef.current = currentPage
    const settingsRef = useRef(settings)
    settingsRef.current = settings
    const onZoomSetRef = useRef(onZoomSet)
    onZoomSetRef.current = onZoomSet
    const onZoomResetRef = useRef(onZoomReset)
    onZoomResetRef.current = onZoomReset
    const handlePagedSideRef = useRef<(side: 'left' | 'right') => void>(() => {})
    const pagesLengthRef = useRef(pages.length)
    pagesLengthRef.current = pages.length
    const isRTLRef = useRef(isRTL)
    isRTLRef.current = isRTL
    const canNextChapterRef = useRef(canNextChapter)
    canNextChapterRef.current = canNextChapter
    const onNextChapterRef = useRef(onNextChapter)
    onNextChapterRef.current = onNextChapter
    const pullNextProgressRef = useRef(0)
    const [pullNextProgress, setPullNextProgress] = useState(0)
    const [clockLabel, setClockLabel] = useState(() =>
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
    )
    const pinchStateRef = useRef({
      active: false,
      startDist: 0,
      startZoom: 100,
      lastAppliedZoom: 100,
    })
    const wasPinchGestureRef = useRef<boolean>(false)
    const suppressNextTapUntilRef = useRef<number>(0)
    const lastTouchEndTimeRef = useRef<number>(0)
    const lastSingleTapRef = useRef<{ x: number; y: number; t: number } | null>(null)
    const pendingTapTimerRef = useRef<number | null>(null)
    const touchGestureRef = useRef<{
      id: number
      startX: number
      startY: number
      startT: number
      moved: boolean
      startScrollLeft: number
      maxScrollX: number
      bottomEdgeTouchY: number | null
    } | null>(null)
    const pinchBadgeTimerRef = useRef<number | null>(null)
    const [pinchZoomBadge, setPinchZoomBadge] = useState<number | null>(null)

    const [naturalDims, setNaturalDims] = useState<
      Record<number, { width: number; height: number }>
    >({})
    const [pageStatuses, setPageStatuses] = useState<
      Record<number, 'loading' | 'loaded' | 'error'>
    >({})
    const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({
      w: 1000,
      h: 720,
    })
    const [hoverZone, setHoverZone] = useState<'left' | 'right' | null>(null)

    const filterStyle = useMemo(() => buildCssFilter(settings.filters), [settings.filters])

    const spreads = useMemo(
      () => buildDoubleSpreads(pages, naturalDims, coverOffset),
      [pages, naturalDims, coverOffset],
    )

    const currentSpreadIdx = useMemo(() => {
      const idx = spreads.findIndex((pair) => pair.includes(currentPage))
      return idx >= 0 ? idx : 0
    }, [spreads, currentPage])

    const activeSpread = spreads[currentSpreadIdx] ?? [0]

    // Measure viewport size for accurate custom zoom & fit sizing
    useEffect(() => {
      const el = containerRef.current
      if (!el) return
      const updateSize = () => {
        setViewportSize((prev) =>
          prev.w === el.clientWidth && prev.h === el.clientHeight
            ? prev
            : { w: el.clientWidth, h: el.clientHeight },
        )
      }
      updateSize()
      const ro = new ResizeObserver(updateSize)
      ro.observe(el)
      return () => ro.disconnect()
    }, [settings.readerMode, isLoadingChapter, pages.length])

    // Ctrl + Mouse Wheel smooth zoom
    useEffect(() => {
      const el = containerRef.current
      if (!el) return
      const handleWheel = (e: WheelEvent) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault()
          const step = e.deltaY < 0 ? 10 : -10
          onZoomDelta(step)
        }
      }
      el.addEventListener('wheel', handleWheel, { passive: false })
      return () => el.removeEventListener('wheel', handleWheel)
    }, [onZoomDelta, settings.readerMode, isLoadingChapter, pages.length])

    // Two-finger touch Pinch-to-Zoom with scroll anchor preservation
    useEffect(() => {
      const el = containerRef.current
      if (!el) return

      const getTouchDist = (t0: Touch, t1: Touch) =>
        Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)

      const capturePagedAnchor = () => {
        const maxX = Math.max(0, el.scrollWidth - el.clientWidth)
        const normLeft =
          isRTLRef.current && maxX > 0 && el.scrollLeft <= 0
            ? maxX + el.scrollLeft
            : el.scrollLeft
        pagedAnchorRef.current = {
          centerXRatio: Math.max(
            0,
            Math.min(1, (normLeft + el.clientWidth * 0.5) / Math.max(1, el.scrollWidth)),
          ),
          centerYRatio: Math.max(
            0,
            Math.min(
              1,
              (el.scrollTop + el.clientHeight * 0.5) / Math.max(1, el.scrollHeight),
            ),
          ),
        }
      }

      const showZoomBadge = (pct: number) => {
        setPinchZoomBadge(pct)
        if (pinchBadgeTimerRef.current !== null) {
          window.clearTimeout(pinchBadgeTimerRef.current)
        }
        pinchBadgeTimerRef.current = window.setTimeout(() => {
          setPinchZoomBadge(null)
        }, 900)
      }

      const handleTouchStart = (e: TouchEvent) => {
        setHoverZone(null)
        const target = e.target as HTMLElement | null
        if (target?.closest('button, a, input, select, textarea')) {
          touchGestureRef.current = null
          return
        }

        if (e.touches.length === 2) {
          touchGestureRef.current = null
          lastSingleTapRef.current = null
          if (pendingTapTimerRef.current !== null) {
            window.clearTimeout(pendingTapTimerRef.current)
            pendingTapTimerRef.current = null
          }
          const dist = getTouchDist(e.touches[0], e.touches[1])
          if (dist < 10) return
          if (settingsRef.current.readerMode === 'webtoon') {
            scrollAnchorRef.current = computeScrollAnchor(
              el,
              pageElsRef.current,
              pagesLengthRef.current,
              isRTLRef.current,
            )
          } else {
            capturePagedAnchor()
          }
          const startZoom =
            settingsRef.current.fitMode === 'custom' ? settingsRef.current.zoom : 100
          pinchStateRef.current = {
            active: true,
            startDist: dist,
            startZoom,
            lastAppliedZoom: startZoom,
          }
          wasPinchGestureRef.current = true
        } else if (e.touches.length === 1) {
          wasPinchGestureRef.current = false
          const touch = e.touches[0]
          const maxScrollX = Math.max(0, el.scrollWidth - el.clientWidth)
          const normLeft =
            isRTLRef.current && maxScrollX > 0 && el.scrollLeft <= 0
              ? maxScrollX + el.scrollLeft
              : el.scrollLeft
          touchGestureRef.current = {
            id: touch.identifier,
            startX: touch.clientX,
            startY: touch.clientY,
            startT: performance.now(),
            moved: false,
            startScrollLeft: normLeft,
            maxScrollX,
            bottomEdgeTouchY:
              el.scrollTop + el.clientHeight >= el.scrollHeight - 12 ? touch.clientY : null,
          }
          pullNextProgressRef.current = 0
          setPullNextProgress(0)
        }
      }

      const handleTouchMove = (e: TouchEvent) => {
        if (pinchStateRef.current.active && e.touches.length === 2) {
          e.preventDefault()
          const dist = getTouchDist(e.touches[0], e.touches[1])
          const ratio = dist / pinchStateRef.current.startDist
          const nextZoom = Math.max(
            25,
            Math.min(300, Math.round(pinchStateRef.current.startZoom * ratio)),
          )
          if (nextZoom !== pinchStateRef.current.lastAppliedZoom) {
            pinchStateRef.current.lastAppliedZoom = nextZoom
            onZoomSetRef.current(nextZoom)
            showZoomBadge(nextZoom)
          }
          return
        }

        const gesture = touchGestureRef.current
        if (gesture && e.touches.length === 1 && e.touches[0].identifier === gesture.id) {
          const dx = e.touches[0].clientX - gesture.startX
          const dy = e.touches[0].clientY - gesture.startY
          if (Math.hypot(dx, dy) > 16) {
            gesture.moved = true
          }
          if (settingsRef.current.readerMode === 'webtoon' && canNextChapterRef.current) {
            const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 12
            if (atBottom) {
              if (gesture.bottomEdgeTouchY === null) {
                gesture.bottomEdgeTouchY = e.touches[0].clientY
              }
              const pullPx = Math.max(0, gesture.bottomEdgeTouchY - e.touches[0].clientY)
              if (pullPx > 12) {
                const nextProg = Math.min(1, (pullPx - 12) / 76)
                pullNextProgressRef.current = nextProg
                setPullNextProgress(nextProg)
              } else if (pullNextProgressRef.current > 0) {
                pullNextProgressRef.current = 0
                setPullNextProgress(0)
              }
            } else if (pullNextProgressRef.current > 0) {
              gesture.bottomEdgeTouchY = null
              pullNextProgressRef.current = 0
              setPullNextProgress(0)
            }
          }
        }
      }

      const handleTouchEnd = (e: TouchEvent) => {
        const now = performance.now()
        lastTouchEndTimeRef.current = now

        const shouldPullTrigger =
          e.type === 'touchend' &&
          pullNextProgressRef.current >= 1 &&
          canNextChapterRef.current
        if (pullNextProgressRef.current > 0) {
          pullNextProgressRef.current = 0
          setPullNextProgress(0)
        }

        if (e.touches.length < 2 && pinchStateRef.current.active) {
          pinchStateRef.current.active = false
          suppressNextTapUntilRef.current = now + 380
        }
        if (e.touches.length === 0 && wasPinchGestureRef.current) {
          suppressNextTapUntilRef.current = now + 380
          wasPinchGestureRef.current = false
          touchGestureRef.current = null
          return
        }

        const gesture = touchGestureRef.current
        if (!gesture || e.touches.length > 0) return
        touchGestureRef.current = null

        if (shouldPullTrigger) {
          suppressNextTapUntilRef.current = now + 400
          onNextChapterRef.current()
          return
        }

        const touch = Array.from(e.changedTouches).find((t) => t.identifier === gesture.id)
        if (!touch) return

        const dx = touch.clientX - gesture.startX
        const dy = touch.clientY - gesture.startY
        const dt = now - gesture.startT

        // Horizontal swipe paging in Single / Double modes when at horizontal edge or not zoomed wide.
        if (
          settingsRef.current.readerMode !== 'webtoon' &&
          Math.abs(dx) >= 54 &&
          Math.abs(dx) >= Math.abs(dy) * 1.4 &&
          dt < 650
        ) {
          const atLeftEdge = gesture.maxScrollX <= 8 || gesture.startScrollLeft <= 6
          const atRightEdge =
            gesture.maxScrollX <= 8 || gesture.maxScrollX - gesture.startScrollLeft <= 6
          const swipeSide: 'left' | 'right' = dx < 0 ? 'right' : 'left'
          const canSwipe = swipeSide === 'right' ? atRightEdge : atLeftEdge
          if (canSwipe) {
            lastSingleTapRef.current = null
            if (pendingTapTimerRef.current !== null) {
              window.clearTimeout(pendingTapTimerRef.current)
              pendingTapTimerRef.current = null
            }
            suppressNextTapUntilRef.current = now + 400
            handlePagedSideRef.current(swipeSide)
            return
          }
        }

        // Double-tap zoom anywhere on reader pages.
        if (!gesture.moved && dt < 280) {
          const prevTap = lastSingleTapRef.current
          if (
            prevTap &&
            now - prevTap.t <= 280 &&
            Math.hypot(touch.clientX - prevTap.x, touch.clientY - prevTap.y) <= 34
          ) {
            lastSingleTapRef.current = null
            if (pendingTapTimerRef.current !== null) {
              window.clearTimeout(pendingTapTimerRef.current)
              pendingTapTimerRef.current = null
            }
            suppressNextTapUntilRef.current = now + 420

            const rect = el.getBoundingClientRect()
            const tapRelX = Math.max(0, Math.min(1, (touch.clientX - rect.left) / Math.max(1, rect.width)))
            if (settingsRef.current.readerMode === 'webtoon') {
              const focalY = el.scrollTop + (touch.clientY - rect.top)
              const pageIdx = findPageIndexAtY(pageElsRef.current, pagesLengthRef.current, focalY)
              const pageEl = pageElsRef.current.get(pageIdx)
              const withinY = pageEl
                ? Math.max(0, Math.min(1, (focalY - pageEl.offsetTop) / Math.max(1, pageEl.offsetHeight)))
                : 0.5
              scrollAnchorRef.current = {
                atTop: false,
                atBottom: false,
                pageIndex: pageIdx,
                withinPageRatio: withinY,
                centerXRatio: tapRelX,
              }
            } else {
              pagedAnchorRef.current = {
                centerXRatio: tapRelX,
                centerYRatio: Math.max(0, Math.min(1, (touch.clientY - rect.top) / Math.max(1, rect.height))),
              }
            }

            const isZoomedIn =
              settingsRef.current.fitMode === 'custom' && settingsRef.current.zoom > 115
            if (isZoomedIn) {
              onZoomResetRef.current()
              showZoomBadge(100)
            } else {
              onZoomSetRef.current(200)
              showZoomBadge(200)
            }
            return
          }
          lastSingleTapRef.current = { x: touch.clientX, y: touch.clientY, t: now }
        }
      }

      el.addEventListener('touchstart', handleTouchStart, { passive: true })
      el.addEventListener('touchmove', handleTouchMove, { passive: false })
      el.addEventListener('touchend', handleTouchEnd, { passive: true })
      el.addEventListener('touchcancel', handleTouchEnd, { passive: true })
      return () => {
        el.removeEventListener('touchstart', handleTouchStart)
        el.removeEventListener('touchmove', handleTouchMove)
        el.removeEventListener('touchend', handleTouchEnd)
        el.removeEventListener('touchcancel', handleTouchEnd)
      }
    }, [settings.readerMode, isLoadingChapter, pages.length])

    const handleDimensions = useCallback((index: number, w: number, h: number) => {
      setNaturalDims((prev) => {
        const existing = prev[index]
        if (existing && existing.width === w && existing.height === h) return prev
        return { ...prev, [index]: { width: w, height: h } }
      })
    }, [])

    const handlePageStatusChange = useCallback(
      (index: number, nextStatus: 'loading' | 'loaded' | 'error') => {
        setPageStatuses((prev) => {
          const cur = prev[index] ?? 'loading'
          if (cur === nextStatus) return prev
          return { ...prev, [index]: nextStatus }
        })
      },
      [],
    )

    // Compute webtoon column width cleanly
    const webtoonColumnWidth = useMemo(() => {
      const sidePad = viewportSize.w < 640 ? 0 : 32
      const avail = Math.max(120, Math.floor(viewportSize.w - sidePad))
      const cap =
        settings.maxContentWidth > 0 && settings.maxContentWidth < 1800
          ? Math.min(avail, settings.maxContentWidth)
          : avail

      if (settings.fitMode === 'width') return cap
      if (settings.fitMode === 'custom') return Math.round(cap * (settings.zoom / 100))
      return cap
    }, [viewportSize.w, settings.maxContentWidth, settings.fitMode, settings.zoom])

    const webtoonSidePad = viewportSize.w < 640 ? 0 : 32
    const webtoonCanPanX =
      settings.fitMode === 'original' ||
      (settings.fitMode === 'custom' &&
        webtoonColumnWidth > Math.max(120, Math.floor(viewportSize.w - webtoonSidePad)))
    const pagedCanPanX =
      settings.fitMode === 'original' ||
      (settings.fitMode === 'custom' && settings.zoom > 100)

    const scrollToPage = useCallback(
      (pageIndex: number, behavior: ScrollBehavior = 'auto') => {
        const container = containerRef.current
        if (!container) return
        if (settings.readerMode !== 'webtoon') {
          container.scrollTop = 0
          scrollAnchorRef.current = { ...DEFAULT_SCROLL_ANCHOR }
          return
        }
        const target = pageElsRef.current.get(pageIndex)
        if (!target) return
        const maxScrollY = Math.max(0, container.scrollHeight - container.clientHeight)
        const targetTop = Math.max(0, Math.min(maxScrollY, target.offsetTop - 8))
        programmaticUntilRef.current =
          performance.now() + (behavior === 'smooth' ? 420 : 120)
        container.scrollTo({ top: targetTop, behavior })
        scrollAnchorRef.current = computeScrollAnchor(
          container,
          pageElsRef.current,
          pages.length,
          isRTL,
          targetTop,
        )
      },
      [settings.readerMode, pages.length, isRTL],
    )

    const scrollStep = useCallback((deltaY: number) => {
      const container = containerRef.current
      if (!container) return
      container.scrollBy({ top: deltaY, behavior: 'smooth' })
    }, [])

    const stepSpread = useCallback(
      (delta: -1 | 1): number => {
        if (settings.readerMode === 'double') {
          const nextSpreadIdx = Math.max(
            0,
            Math.min(spreads.length - 1, currentSpreadIdx + delta),
          )
          const pair = spreads[nextSpreadIdx]
          return pair ? pair[0] : currentPage
        }
        return Math.max(0, Math.min(pages.length - 1, currentPage + delta))
      },
      [settings.readerMode, spreads, currentSpreadIdx, currentPage, pages.length],
    )

    useImperativeHandle(
      ref,
      () => ({
        scrollToPage,
        scrollStep,
        getScrollContainer: () => containerRef.current,
        stepSpread,
      }),
      [scrollToPage, scrollStep, stepSpread],
    )

    // Cancel pending animation frames & timers on unmount
    useEffect(() => {
      return () => {
        if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current)
        if (restoreRafRef.current !== null) cancelAnimationFrame(restoreRafRef.current)
        if (pinchBadgeTimerRef.current !== null) {
          window.clearTimeout(pinchBadgeTimerRef.current)
        }
      }
    }, [])

    // Reset paged scroll anchor when page changes
    useEffect(() => {
      pagedAnchorRef.current = null
    }, [chapterContent.chapter.id, settings.readerMode, currentPage])

    // Reset dims and load state maps when chapter changes
    useEffect(() => {
      setNaturalDims({})
      setPageStatuses({})
      pullNextProgressRef.current = 0
      setPullNextProgress(0)
    }, [chapterContent.chapter.id])

    // Update immersive clock every 30s only while visible
    useEffect(() => {
      if (!immersiveStatusVisible) return
      const sync = () =>
        setClockLabel(
          new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }),
        )
      sync()
      const timer = window.setInterval(sync, 30000)
      return () => window.clearInterval(timer)
    }, [immersiveStatusVisible])

    // Restore webtoon scroll/page position once per (chapterId, readerMode)
    useEffect(() => {
      if (isLoadingChapter || pages.length === 0) return
      const container = containerRef.current
      if (!container) return

      const chId = chapterContent.chapter.id
      const restoreKey = `${chId}|${settings.readerMode}`
      if (restoredKeyRef.current === restoreKey) return

      if (restoreRafRef.current !== null) {
        cancelAnimationFrame(restoreRafRef.current)
        restoreRafRef.current = null
      }

      const isNewChapter = lastRestoredChapterRef.current !== chId
      lastRestoredChapterRef.current = chId
      restoredKeyRef.current = restoreKey

      if (settings.readerMode === 'webtoon') {
        const targetPage = isNewChapter
          ? Math.max(0, Math.min(pages.length - 1, chapterContent.chapter.lastPage || 0))
          : currentPageRef.current
        const targetRatio = isNewChapter ? chapterContent.chapter.lastScrollRatio : 0

        restoreRafRef.current = requestAnimationFrame(() => {
          restoreRafRef.current = null
          if (targetPage > 0) {
            scrollToPage(targetPage, 'auto')
          } else if (isNewChapter && targetRatio > 0.02) {
            const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight)
            const targetTop = Math.round(maxScroll * targetRatio)
            programmaticUntilRef.current = performance.now() + 120
            container.scrollTop = targetTop
            scrollAnchorRef.current = computeScrollAnchor(
              container,
              pageElsRef.current,
              pages.length,
              isRTL,
              targetTop,
            )
          } else {
            programmaticUntilRef.current = performance.now() + 120
            container.scrollTop = 0
            scrollAnchorRef.current = { ...DEFAULT_SCROLL_ANCHOR }
          }
        })
      } else {
        container.scrollTop = 0
        scrollAnchorRef.current = { ...DEFAULT_SCROLL_ANCHOR }
      }
    }, [
      chapterContent.chapter.id,
      chapterContent.chapter.lastPage,
      chapterContent.chapter.lastScrollRatio,
      pages.length,
      settings.readerMode,
      isLoadingChapter,
      isRTL,
      scrollToPage,
    ])

    // Preserve vertical page-relative reading position & horizontal center on zoom/layout changes
    const layoutKey = `${webtoonColumnWidth}|${settings.fitMode}|${settings.zoom}|${settings.pageGap}|${settings.maxContentWidth}|${viewportSize.w}`

    useLayoutEffect(() => {
      const chId = chapterContent.chapter.id
      if (settings.readerMode !== 'webtoon' || isLoadingChapter || pages.length === 0) {
        prevLayoutContextRef.current = null
        return
      }

      const container = containerRef.current
      if (!container) {
        prevLayoutContextRef.current = null
        return
      }

      const prev = prevLayoutContextRef.current
      if (!prev || prev.chId !== chId || prev.readerMode !== settings.readerMode) {
        prevLayoutContextRef.current = {
          chId,
          readerMode: settings.readerMode,
          layoutKey,
        }
        return
      }

      if (prev.layoutKey === layoutKey) return

      prevLayoutContextRef.current = {
        chId,
        readerMode: settings.readerMode,
        layoutKey,
      }

      const anchor = scrollAnchorRef.current
      isRestoringZoomRef.current = true
      programmaticUntilRef.current = performance.now() + 180

      try {
        const maxScrollY = Math.max(0, container.scrollHeight - container.clientHeight)
        if (anchor.atTop) {
          container.scrollTop = 0
        } else if (anchor.atBottom) {
          container.scrollTop = maxScrollY
        } else {
          const targetEl = pageElsRef.current.get(anchor.pageIndex)
          if (targetEl) {
            const newFocalY =
              targetEl.offsetTop + anchor.withinPageRatio * targetEl.offsetHeight
            const nextScrollTop = newFocalY - container.clientHeight * 0.5
            container.scrollTop = Math.max(0, Math.min(maxScrollY, nextScrollTop))
          }
        }

        if (container.scrollWidth > container.clientWidth) {
          const maxScrollX = container.scrollWidth - container.clientWidth
          const targetLeft = Math.max(
            0,
            Math.min(
              maxScrollX,
              anchor.centerXRatio * container.scrollWidth - container.clientWidth * 0.5,
            ),
          )
          container.scrollLeft = isRTL ? targetLeft - maxScrollX : targetLeft
        }
      } finally {
        isRestoringZoomRef.current = false
      }
    }, [
      chapterContent.chapter.id,
      settings.readerMode,
      isLoadingChapter,
      pages.length,
      layoutKey,
      isRTL,
    ])

    // Preserve scroll center on zoom changes in single/double paged modes
    const pagedZoomKey = `${settings.fitMode}|${settings.zoom}|${settings.maxContentWidth}|${viewportSize.w}|${viewportSize.h}`

    useLayoutEffect(() => {
      const chId = chapterContent.chapter.id
      if (settings.readerMode === 'webtoon' || isLoadingChapter || pages.length === 0) {
        prevPagedContextRef.current = null
        return
      }
      const container = containerRef.current
      if (!container) {
        prevPagedContextRef.current = null
        return
      }
      const prev = prevPagedContextRef.current
      if (!prev || prev.chId !== chId || prev.readerMode !== settings.readerMode) {
        prevPagedContextRef.current = {
          chId,
          readerMode: settings.readerMode,
          zoomKey: pagedZoomKey,
        }
        return
      }
      if (prev.zoomKey === pagedZoomKey) return
      prevPagedContextRef.current = {
        chId,
        readerMode: settings.readerMode,
        zoomKey: pagedZoomKey,
      }

      const anchor = pagedAnchorRef.current ?? { centerXRatio: 0.5, centerYRatio: 0.5 }
      isRestoringZoomRef.current = true
      try {
        if (container.scrollHeight > container.clientHeight) {
          const maxY = container.scrollHeight - container.clientHeight
          const targetTop = Math.max(
            0,
            Math.min(
              maxY,
              anchor.centerYRatio * container.scrollHeight - container.clientHeight * 0.5,
            ),
          )
          container.scrollTop = targetTop
        }
        if (container.scrollWidth > container.clientWidth) {
          const maxX = container.scrollWidth - container.clientWidth
          const targetLeft = Math.max(
            0,
            Math.min(
              maxX,
              anchor.centerXRatio * container.scrollWidth - container.clientWidth * 0.5,
            ),
          )
          container.scrollLeft = isRTL ? targetLeft - maxX : targetLeft
        }
      } finally {
        isRestoringZoomRef.current = false
      }
    }, [
      chapterContent.chapter.id,
      settings.readerMode,
      isLoadingChapter,
      pages.length,
      pagedZoomKey,
      isRTL,
    ])

    // Webtoon synchronous scroll anchor capture + rAF progress tracker
    const handleScroll = useCallback(() => {
      if (settings.readerMode !== 'webtoon') {
        if (isRestoringZoomRef.current) return
        const container = containerRef.current
        if (!container) return
        const maxX = Math.max(0, container.scrollWidth - container.clientWidth)
        const normLeft =
          isRTL && maxX > 0 && container.scrollLeft <= 0
            ? maxX + container.scrollLeft
            : container.scrollLeft
        pagedAnchorRef.current = {
          centerXRatio: Math.max(
            0,
            Math.min(
              1,
              (normLeft + container.clientWidth * 0.5) /
                Math.max(1, container.scrollWidth),
            ),
          ),
          centerYRatio: Math.max(
            0,
            Math.min(
              1,
              (container.scrollTop + container.clientHeight * 0.5) /
                Math.max(1, container.scrollHeight),
            ),
          ),
        }
        return
      }
      if (isRestoringZoomRef.current || performance.now() < programmaticUntilRef.current) {
        return
      }
      const container = containerRef.current
      if (!container || pages.length === 0) return

      scrollAnchorRef.current = computeScrollAnchor(
        container,
        pageElsRef.current,
        pages.length,
        isRTL,
      )

      if (scrollRafRef.current !== null) return

      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null
        if (isRestoringZoomRef.current || performance.now() < programmaticUntilRef.current) {
          return
        }
        const el = containerRef.current
        if (!el || pages.length === 0) return

        const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight)
        const scrollRatio = Math.min(1, Math.max(0, el.scrollTop / maxScroll))
        const focalY = el.scrollTop + el.clientHeight * 0.34
        const bestIdx = findPageIndexAtY(pageElsRef.current, pages.length, focalY)

        onPageChange(bestIdx, scrollRatio)
      })
    }, [settings.readerMode, pages.length, isRTL, onPageChange])

    // Compute single/double page sizing styles
    const fitMaxHeight = isMobileViewport
      ? hasOverlayHeader
        ? 'calc(var(--koma-vh, 100vh) - 148px - var(--koma-safe-top) - var(--koma-safe-bottom))'
        : 'calc(var(--koma-vh, 100vh) - 160px - var(--koma-safe-bottom))'
      : 'calc(100vh - 116px)'

    const pagedImageStyle = useMemo<React.CSSProperties>(() => {
      const zoomFactor = settings.zoom / 100
      if (settings.fitMode === 'height') {
        return {
          maxHeight: fitMaxHeight,
          maxWidth: '100%',
          width: 'auto',
          height: 'auto',
          objectFit: 'contain',
        }
      }
      if (settings.fitMode === 'width') {
        const cap =
          settings.maxContentWidth > 0 && settings.maxContentWidth < 1800
            ? `${settings.maxContentWidth}px`
            : '100%'
        return {
          width: '100%',
          maxWidth: cap,
          height: 'auto',
        }
      }
      if (settings.fitMode === 'original') {
        return {
          width: 'auto',
          height: 'auto',
          maxWidth: 'none',
          maxHeight: 'none',
        }
      }
      // Custom zoom
      const baseH = Math.max(360, viewportSize.h - 116)
      return {
        height: `${Math.round(baseH * zoomFactor)}px`,
        width: 'auto',
        maxWidth: 'none',
      }
    }, [
      settings.fitMode,
      settings.zoom,
      settings.maxContentWidth,
      viewportSize.h,
      fitMaxHeight,
    ])

    const doubleTwoPageStyle = useMemo<React.CSSProperties>(() => {
      const zoomFactor = settings.zoom / 100
      if (settings.fitMode === 'height') {
        return {
          maxHeight: fitMaxHeight,
          maxWidth: `${Math.max(80, Math.floor((viewportSize.w - (isMobileViewport ? 24 : 48)) / 2))}px`,
          width: 'auto',
          height: 'auto',
          objectFit: 'contain',
        }
      }
      if (settings.fitMode === 'width') {
        const horizPad = isMobileViewport ? 20 : 40
        const capTotal =
          settings.maxContentWidth > 0 && settings.maxContentWidth < 1800
            ? Math.min(viewportSize.w - horizPad, Math.round(settings.maxContentWidth * 1.45))
            : viewportSize.w - horizPad
        const perPageMaxW = Math.max(80, Math.floor((capTotal - 12) / 2))
        return {
          width: '100%',
          maxWidth: `${perPageMaxW}px`,
          height: 'auto',
        }
      }
      if (settings.fitMode === 'original') {
        return {
          width: 'auto',
          height: 'auto',
          maxWidth: 'none',
          maxHeight: 'none',
        }
      }
      const baseH = Math.max(360, viewportSize.h - 116)
      return {
        height: `${Math.round(baseH * zoomFactor)}px`,
        width: 'auto',
        maxWidth: 'none',
      }
    }, [
      settings.fitMode,
      settings.zoom,
      settings.maxContentWidth,
      viewportSize.w,
      viewportSize.h,
      fitMaxHeight,
    ])

    // Click navigation handler for single / double modes
    const handlePagedSideAction = (side: 'left' | 'right') => {
      const goNext =
        settings.readingDirection === 'rtl' ? side === 'left' : side === 'right'
      const targetIdx = stepSpread(goNext ? 1 : -1)
      if (targetIdx !== currentPage) {
        onPageChange(
          targetIdx,
          pages.length > 1 ? targetIdx / (pages.length - 1) : 0,
        )
      } else if (goNext && canNextChapter) {
        onNextChapter()
      } else if (!goNext && canPrevChapter) {
        onPrevChapter()
      }
    }
    handlePagedSideRef.current = handlePagedSideAction

    const scheduleOrRunSingleTap = (action: () => void) => {
      const fromTouch = performance.now() - lastTouchEndTimeRef.current < 160
      if (!fromTouch) {
        action()
        return
      }
      if (pendingTapTimerRef.current !== null) {
        window.clearTimeout(pendingTapTimerRef.current)
      }
      pendingTapTimerRef.current = window.setTimeout(() => {
        pendingTapTimerRef.current = null
        action()
      }, 210)
    }

    if (isLoadingChapter) {
      return (
        <div className="mr-fade-in flex flex-1 flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
          <Loader2 className="h-7 w-7 animate-spin text-[var(--accent-primary)]" />
          <p className="text-sm font-medium">{t.reader.loadingChapter}</p>
        </div>
      )
    }

    if (pages.length === 0) {
      return (
        <div className="mr-fade-in flex flex-1 flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] p-6 text-center">
          <ImageOff className="h-9 w-9 text-[var(--text-muted)]" />
          <p className="text-sm text-[var(--text-secondary)]">
            {t.reader.noPagesInChapter}
          </p>
        </div>
      )
    }

    const immersiveStatusPill = immersiveStatusVisible && (
      <div
        dir="ltr"
        className="glass-panel tabular-mono pointer-events-none fixed top-[calc(0.6rem+var(--koma-safe-top))] ltr:right-3 rtl:left-3 z-20 flex items-center gap-2 rounded-full border border-[var(--glass-border)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] opacity-85"
      >
        <span>{clockLabel}</span>
        {isAndroid && batteryInfo && batteryInfo.level >= 0 && (
          <>
            <span className="opacity-40">•</span>
            <span className="inline-flex items-center gap-1">
              {batteryInfo.state === 'charging' || batteryInfo.state === 'full' ? (
                <BatteryCharging className="h-3 w-3 text-emerald-400" />
              ) : (
                <Battery className="h-3 w-3" />
              )}
              <span>{Math.round(batteryInfo.level * 100)}%</span>
            </span>
          </>
        )}
      </div>
    )

    if (settings.readerMode === 'webtoon') {
      return (
        <div
          ref={containerRef}
          onScroll={handleScroll}
          onClick={(e) => {
            if (performance.now() < suppressNextTapUntilRef.current) return
            if ((e.target as HTMLElement).closest('button, a, input')) return
            scheduleOrRunSingleTap(onMiddleClickArea)
          }}
          className={`relative flex-1 ${
            webtoonCanPanX
              ? 'overflow-auto overscroll-x-contain'
              : 'overflow-y-auto overflow-x-hidden overscroll-x-none'
          } bg-[var(--bg-canvas)] ${
            isMobileViewport
              ? hasOverlayHeader
                ? 'px-0 pt-[calc(3.75rem+var(--koma-safe-top))] pb-[calc(7.75rem+var(--koma-safe-bottom))]'
                : 'px-0 pt-1 pb-[calc(7.75rem+var(--koma-safe-bottom))]'
              : 'px-3 pt-4 pb-28'
          }`}
          style={{ touchAction: webtoonCanPanX ? 'pan-x pan-y' : 'pan-y' }}
        >
          {immersiveStatusPill}
          {pinchZoomBadge !== null && (
            <div
              dir="ltr"
              className="glass-panel tabular-mono pointer-events-none fixed top-[calc(4.5rem+var(--koma-safe-top))] left-1/2 z-30 -translate-x-1/2 rounded-full border border-[var(--glass-border)] px-3 py-1 text-xs font-bold text-[var(--text-primary)]"
            >
              {pinchZoomBadge}%
            </div>
          )}
          <div
            className="mx-auto flex flex-col items-center"
            style={{
              gap: `${settings.pageGap}px`,
              width:
                settings.fitMode === 'original'
                  ? 'max-content'
                  : `${webtoonColumnWidth}px`,
              maxWidth: webtoonCanPanX ? undefined : '100%',
              minWidth: settings.fitMode === 'original' ? '100%' : undefined,
            }}
          >
            {pages.map((page, idx) => {
              const dims = naturalDims[page.index]
              const w = dims?.width || page.width
              const h = dims?.height || page.height
              const cssOrigW = isPdf ? pdfPtToCssPx(w) : w
              const cssOrigH = isPdf ? pdfPtToCssPx(h) : h
              const aspectRatio = w > 0 && h > 0 ? `${w} / ${h}` : '5 / 7'
              const isNearCurrent = isPdf
                ? Math.abs(idx - currentPage) <= 1
                : Math.abs(idx - currentPage) <= 6

              const imgStyle: React.CSSProperties =
                settings.fitMode === 'height'
                  ? {
                      maxHeight: '88vh',
                      width: 'auto',
                      maxWidth: '100%',
                    }
                  : settings.fitMode === 'original'
                  ? {
                      width: cssOrigW > 0 ? `${cssOrigW}px` : 'auto',
                      height: 'auto',
                      maxWidth: 'none',
                    }
                  : {
                      width: '100%',
                      height: 'auto',
                    }

              let containIntrinsicSize = 'auto 980px'
              if (w > 0 && h > 0) {
                if (settings.fitMode === 'width' || settings.fitMode === 'custom') {
                  const estH = Math.max(120, Math.round((webtoonColumnWidth * h) / w))
                  containIntrinsicSize = `${webtoonColumnWidth}px ${estH}px`
                } else if (settings.fitMode === 'original') {
                  containIntrinsicSize = `${cssOrigW}px ${cssOrigH}px`
                }
              }

              const pageStatus = pageStatuses[page.index] ?? 'loading'
              const isUnloaded = pageStatus === 'loading'
              const pageWrapperClass =
                settings.fitMode === 'height'
                  ? undefined
                  : settings.fitMode === 'original'
                  ? `relative block w-fit mx-auto leading-none${isUnloaded ? ' h-full' : ''}`
                  : `relative block w-full leading-none${isUnloaded ? ' h-full' : ''}`

              let pdfDisplayCssW = webtoonColumnWidth
              if (settings.fitMode === 'height') {
                const estH = Math.max(240, viewportSize.h * 0.88)
                pdfDisplayCssW = w > 0 && h > 0 ? Math.round(estH * (w / h)) : webtoonColumnWidth
              } else if (settings.fitMode === 'original') {
                pdfDisplayCssW = cssOrigW > 0 ? cssOrigW : webtoonColumnWidth
              }
              const pdfTargetWidthPx = Math.max(
                320,
                Math.round(pdfDisplayCssW * getEffectiveDpr()),
              )

              return (
                <div
                  key={`${chapterContent.chapter.id}-${page.index}`}
                  ref={(el) => {
                    if (el) pageElsRef.current.set(page.index, el)
                    else pageElsRef.current.delete(page.index)
                  }}
                  className={`webtoon-page-frame relative w-full${
                    isUnloaded ? ' overflow-hidden bg-[var(--bg-subtle)]' : ''
                  }`}
                  style={{
                    width:
                      isUnloaded && settings.fitMode === 'original' && cssOrigW > 0
                        ? `${cssOrigW}px`
                        : undefined,
                    aspectRatio:
                      isUnloaded && settings.fitMode !== 'height' ? aspectRatio : undefined,
                    containIntrinsicSize,
                  }}
                >
                  {isPdf ? (
                    <PdfPageImage
                      chapterId={chapterContent.chapter.id}
                      sizeBytes={chapterContent.chapter.sizeBytes}
                      targetWidthPx={pdfTargetWidthPx}
                      lazyObserve
                      scrollContainerRef={containerRef}
                      page={page}
                      filterStyle={filterStyle}
                      warmth={settings.filters.warmth}
                      showPageBadge={settings.showPageNumbers}
                      failedLabel={t.reader.failedImage}
                      retryLabel={t.reader.retry}
                      wrapperClassName={pageWrapperClass}
                      onDimensions={handleDimensions}
                      onStatusChange={handlePageStatusChange}
                      eager={isNearCurrent}
                      style={imgStyle}
                    />
                  ) : (
                    <PageImage
                      page={page}
                      filterStyle={filterStyle}
                      warmth={settings.filters.warmth}
                      showPageBadge={settings.showPageNumbers}
                      failedLabel={t.reader.failedImage}
                      retryLabel={t.reader.retry}
                      wrapperClassName={pageWrapperClass}
                      onDimensions={handleDimensions}
                      onStatusChange={handlePageStatusChange}
                      eager={isNearCurrent}
                      style={imgStyle}
                    />
                  )}
                </div>
              )
            })}

            {/* End of Chapter Landing Footer */}
            <div className="glass-card mt-8 flex w-full max-w-lg flex-col items-center gap-3 rounded-2xl border border-[var(--glass-border)] px-6 py-7 text-center">
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                {t.reader.endOfChapter}
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {interpolate(t.reader.endOfChapterHint, {
                  title: chapterContent.chapter.title,
                })}
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2.5">
                {canPrevChapter && (
                  <button
                    type="button"
                    onClick={onPrevChapter}
                    className="ui-transition inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    {isRTL ? (
                      <ChevronRight className="h-4 w-4" />
                    ) : (
                      <ChevronLeft className="h-4 w-4" />
                    )}
                    <span>{t.reader.prevChapterBtn}</span>
                  </button>
                )}
                {canNextChapter && (
                  <button
                    type="button"
                    onClick={onNextChapter}
                    className="ui-transition inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-5 py-2 text-xs font-semibold text-white shadow-md hover:bg-[var(--accent-primary-hover)]"
                  >
                    <span>{t.reader.nextChapterBtn}</span>
                    {isRTL ? (
                      <ChevronLeft className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </button>
                )}
              </div>
              {canNextChapter && (pullNextProgress > 0 || isMobileViewport) && (
                <div className="mt-2 w-full max-w-xs space-y-1.5">
                  <p className="text-[11px] font-medium text-[var(--accent-primary)]">
                    {pullNextProgress >= 1
                      ? t.reader.pullNextRelease
                      : t.reader.pullNextHint}
                  </p>
                  {pullNextProgress > 0 && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-hover)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-75"
                        style={{ width: `${Math.round(pullNextProgress * 100)}%` }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )
    }

    // Single Page or Double Spread Mode
    const isDouble = settings.readerMode === 'double'
    const spreadPages = isDouble
      ? activeSpread.map((idx) => pages[idx]).filter(Boolean)
      : [pages[Math.max(0, Math.min(pages.length - 1, currentPage))]].filter(Boolean)

    const handlePagedMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
      if (isMobileViewport) return
      const el = containerRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const relX = e.clientX - rect.left
      if (relX > el.clientWidth - 16) {
        setHoverZone(null)
        return
      }
      if (relX < rect.width * 0.28) setHoverZone('left')
      else if (relX > rect.width * 0.72) setHoverZone('right')
      else setHoverZone(null)
    }

    const handlePagedClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (performance.now() < suppressNextTapUntilRef.current) return
      if ((e.target as HTMLElement).closest('button, a, input')) return
      const el = containerRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const relX = e.clientX - rect.left
      const relY = e.clientY - rect.top
      // Ignore scrollbar clicks
      if (relX > el.clientWidth - 16 || relY > el.clientHeight - 16) return

      if (relX < rect.width * 0.28) {
        scheduleOrRunSingleTap(() => handlePagedSideAction('left'))
      } else if (relX > rect.width * 0.72) {
        scheduleOrRunSingleTap(() => handlePagedSideAction('right'))
      } else {
        scheduleOrRunSingleTap(onMiddleClickArea)
      }
    }

    return (
      <div className="relative flex flex-1 overflow-hidden bg-[var(--bg-canvas)]">
        <div
          ref={containerRef}
          onScroll={handleScroll}
          onMouseMove={handlePagedMouseMove}
          onMouseLeave={() => setHoverZone(null)}
          onClick={handlePagedClick}
          className={`relative flex flex-1 ${
            pagedCanPanX
              ? 'overflow-auto overscroll-x-contain'
              : 'overflow-y-auto overflow-x-hidden overscroll-x-none'
          } ${
            isMobileViewport
              ? hasOverlayHeader
                ? 'px-2 pt-[calc(3.75rem+var(--koma-safe-top))] pb-[calc(7.75rem+var(--koma-safe-bottom))]'
                : 'px-2 pt-2 pb-[calc(7.75rem+var(--koma-safe-bottom))]'
              : 'px-4 pt-4 pb-24'
          }`}
          style={{
            cursor: hoverZone ? 'pointer' : 'default',
            touchAction: pagedCanPanX ? 'pan-x pan-y' : 'pan-y',
          }}
        >
          {immersiveStatusPill}
          {pinchZoomBadge !== null && (
            <div
              dir="ltr"
              className="glass-panel tabular-mono pointer-events-none fixed top-[calc(4.5rem+var(--koma-safe-top))] left-1/2 z-30 -translate-x-1/2 rounded-full border border-[var(--glass-border)] px-3 py-1 text-xs font-bold text-[var(--text-primary)]"
            >
              {pinchZoomBadge}%
            </div>
          )}
          {/* Paged Center Stage */}
          <div
            key={`${chapterContent.chapter.id}-${settings.readerMode}-${spreadPages.map((p) => p.index).join('-')}`}
            dir={settings.readingDirection}
            className="mr-fade-in m-auto flex min-h-full items-center justify-center gap-2"
          >
            {spreadPages.map((page) => {
              const dims = naturalDims[page.index]
              const w = dims?.width || page.width
              const h = dims?.height || page.height
              const twoSpread = isDouble && spreadPages.length === 2
              let pageStyle = twoSpread ? doubleTwoPageStyle : pagedImageStyle

              let displayCssW = Math.max(120, viewportSize.w - (isMobileViewport ? 16 : 32))
              if (settings.fitMode === 'original' && isPdf && w > 0) {
                const cssOrigW = pdfPtToCssPx(w)
                pageStyle = {
                  width: `${cssOrigW}px`,
                  height: 'auto',
                  maxWidth: 'none',
                  maxHeight: 'none',
                }
                displayCssW = cssOrigW
              } else if (settings.fitMode === 'width') {
                const horizPad = isMobileViewport ? 16 : 32
                if (twoSpread) {
                  const spreadPad = isMobileViewport ? 20 : 40
                  const capTotal =
                    settings.maxContentWidth > 0 && settings.maxContentWidth < 1800
                      ? Math.min(viewportSize.w - spreadPad, Math.round(settings.maxContentWidth * 1.45))
                      : viewportSize.w - spreadPad
                  displayCssW = Math.max(80, Math.floor((capTotal - 12) / 2))
                } else {
                  displayCssW =
                    settings.maxContentWidth > 0 && settings.maxContentWidth < 1800
                      ? Math.min(viewportSize.w - horizPad, settings.maxContentWidth)
                      : Math.max(120, viewportSize.w - horizPad)
                }
              } else if (settings.fitMode === 'height') {
                const fitH = Math.max(200, viewportSize.h - (isMobileViewport ? 148 : 116))
                const maxSingleW = twoSpread
                  ? Math.max(80, Math.floor((viewportSize.w - (isMobileViewport ? 24 : 48)) / 2))
                  : Math.max(120, viewportSize.w - (isMobileViewport ? 16 : 32))
                displayCssW =
                  w > 0 && h > 0 ? Math.min(maxSingleW, Math.round(fitH * (w / h))) : maxSingleW
              } else if (settings.fitMode === 'custom') {
                const targetH = Math.round(
                  Math.max(360, viewportSize.h - 116) * (settings.zoom / 100),
                )
                displayCssW =
                  w > 0 && h > 0
                    ? Math.round(targetH * (w / h))
                    : Math.round(Math.max(300, viewportSize.w * 0.7) * (settings.zoom / 100))
              }
              const pdfTargetWidthPx = Math.max(
                320,
                Math.round(displayCssW * getEffectiveDpr()),
              )

              return (
                <div
                  key={`${chapterContent.chapter.id}-${page.index}`}
                  className="relative flex items-center justify-center shadow-2xl"
                >
                  {isPdf ? (
                    <PdfPageImage
                      chapterId={chapterContent.chapter.id}
                      sizeBytes={chapterContent.chapter.sizeBytes}
                      targetWidthPx={pdfTargetWidthPx}
                      lazyObserve={false}
                      page={page}
                      filterStyle={filterStyle}
                      warmth={settings.filters.warmth}
                      showPageBadge={settings.showPageNumbers}
                      failedLabel={t.reader.failedImage}
                      retryLabel={t.reader.retry}
                      onDimensions={handleDimensions}
                      eager
                      style={pageStyle}
                    />
                  ) : (
                    <PageImage
                      page={page}
                      filterStyle={filterStyle}
                      warmth={settings.filters.warmth}
                      showPageBadge={settings.showPageNumbers}
                      failedLabel={t.reader.failedImage}
                      retryLabel={t.reader.retry}
                      onDimensions={handleDimensions}
                      eager
                      style={pageStyle}
                    />
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Viewport-Scoped Directional Hover Cue Badges (non-blocking) */}
        <div
          dir="ltr"
          className="pointer-events-none absolute inset-y-0 inset-x-0 flex items-center justify-between px-4"
        >
          <span
            className={`glass-panel flex h-10 w-10 items-center justify-center rounded-full border border-[var(--glass-border)] text-[var(--text-primary)] transition-opacity duration-150 ${
              hoverZone === 'left' ? 'opacity-90' : 'opacity-0'
            }`}
          >
            <ChevronLeft className="h-5 w-5" />
          </span>
          <span
            className={`glass-panel flex h-10 w-10 items-center justify-center rounded-full border border-[var(--glass-border)] text-[var(--text-primary)] transition-opacity duration-150 ${
              hoverZone === 'right' ? 'opacity-90' : 'opacity-0'
            }`}
          >
            <ChevronRight className="h-5 w-5" />
          </span>
        </div>
      </div>
    )
  },
)
