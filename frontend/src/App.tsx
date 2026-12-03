import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { System } from '@wailsio/runtime'
import { AboutModal } from './components/AboutModal'
import { AndroidLibraryModal, SafImportOrigin } from './components/AndroidLibraryModal'
import { DragDropOverlay } from './components/DragDropOverlay'
import { FloatingHud } from './components/FloatingHud'
import { LibraryView } from './components/LibraryView'
import { ReaderViewport, ReaderViewportHandle } from './components/ReaderViewport'
import { SettingsDrawer } from './components/SettingsDrawer'
import { ShortcutsModal } from './components/ShortcutsModal'
import { SidebarDrawer } from './components/SidebarDrawer'
import { ThumbnailDrawer } from './components/ThumbnailDrawer'
import { TitleBar } from './components/TitleBar'
import { ToastContainer } from './components/ToastContainer'
import { WelcomeScreen } from './components/WelcomeScreen'
import {
  api,
  createBrowserDemoResult,
  createBrowserFilesResult,
  DEFAULT_APP_INFO,
  isWailsEnv,
} from './api/wailsBridge'
import { pdfEngine } from './pdf/pdfEngine'
import { useAutoScroll } from './hooks/useAutoScroll'
import { useImagePreloader } from './hooks/useImagePreloader'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { useSidebarSwipe } from './hooks/useSidebarSwipe'
import { getTranslations, interpolate } from './i18n'
import {
  ActiveModal,
  AndroidBatteryInfo,
  ChapterContent,
  ChapterSummary,
  DEFAULT_FILTERS,
  DEFAULT_SETTINGS,
  HistoryEntry,
  ImageFilters,
  LibraryEntry,
  LibraryScanResult,
  OpenProgressEvent,
  OpenResult,
  PlatformInfo,
  ReaderMode,
  ReaderSettings,
  Theme,
  ToastMessage,
} from './types/reader'

type WailsInternalWindow = Window & {
  _wails?: {
    setResizable?: (resizable: boolean) => void
  }
}

const NO_RESIZE_SELECTOR = '[data-no-drag="true"], button, a, input, select, textarea'

function isProtectedInteractiveTarget(target: EventTarget | null): boolean {
  const el =
    target instanceof Element
      ? target
      : target instanceof Node
        ? target.parentElement
        : null
  return Boolean(el?.closest(NO_RESIZE_SELECTOR))
}

function isTempStagedPath(path: string | undefined | null): boolean {
  return Boolean(path && /[\\/](?:wails-picker|koma-library)[\\/]/i.test(path))
}

function hasFinishedChapter(
  chapter: ChapterContent | null,
  pageIdx: number,
  scrollRatio: number,
  readerMode: ReaderMode,
): boolean {
  if (!chapter) return false
  const total = chapter.pages.length
  if (total <= 1) return true
  if (pageIdx >= total - 1) return true
  if (readerMode === 'double' && pageIdx >= total - 2) return true
  if (readerMode === 'webtoon' && scrollRatio >= 0.96) return true
  return false
}

export function App() {
  const [settings, setSettings] = useState<ReaderSettings>(DEFAULT_SETTINGS)
  const [platformInfo, setPlatformInfo] = useState<PlatformInfo>(() => {
    const isAndroid = System.IsAndroid()
    const mobileHint =
      System.IsMobile() ||
      (typeof navigator !== 'undefined' &&
        /android|iphone|ipad|ipod/i.test(navigator.userAgent || ''))
    return {
      os: isAndroid ? 'android' : System.IsIOS() ? 'ios' : 'web',
      isMobile: mobileHint,
      canPickFolder: isAndroid || !mobileHint,
      canOpenDataFolder: !mobileHint,
    }
  })
  const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  )
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false)
  const [mobileHudHidden, setMobileHudHidden] = useState<boolean>(false)
  const [appInfo, setAppInfo] = useState(DEFAULT_APP_INFO)
  const [chapters, setChapters] = useState<ChapterSummary[]>([])
  const [activeChapter, setActiveChapter] = useState<ChapterContent | null>(null)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [currentPage, setCurrentPage] = useState<number>(0)
  const [coverOffset, setCoverOffset] = useState<boolean>(false)

  const [sidebarTab, setSidebarTab] = useState<'chapters' | 'history' | 'library'>('chapters')
  const [libraryOpen, setLibraryOpen] = useState<boolean>(false)
  const [libraryCurrentDir, setLibraryCurrentDir] = useState<string>('')
  const [libraryScan, setLibraryScan] = useState<LibraryScanResult>({
    roots: [],
    current: '',
    entries: [],
    errors: [],
  })
  const [libraryLoading, setLibraryLoading] = useState<boolean>(false)
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false)
  const [thumbnailsOpen, setThumbnailsOpen] = useState<boolean>(false)
  const [activeModal, setActiveModal] = useState<ActiveModal>('none')
  const [isMaximized, setIsMaximized] = useState<boolean>(false)
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false)
  const [zenVisible, setZenVisible] = useState<boolean>(true)
  const [zenBannerVisible, setZenBannerVisible] = useState<boolean>(false)
  const [isLoadingChapter, setIsLoadingChapter] = useState<boolean>(false)
  const [isProbingPdf, setIsProbingPdf] = useState<boolean>(false)
  const [openProgress, setOpenProgress] = useState<OpenProgressEvent | null>(null)
  const [isDraggingFiles, setIsDraggingFiles] = useState<boolean>(false)
  const [autoScrollPlaying, setAutoScrollPlaying] = useState<boolean>(false)
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const [batteryInfo, setBatteryInfo] = useState<AndroidBatteryInfo | null>(() =>
    System.IsAndroid() ? api.android.getBatteryInfo() : null,
  )

  const viewportRef = useRef<ReaderViewportHandle>(null)
  const browserFileInputRef = useRef<HTMLInputElement>(null)
  const dragDepthRef = useRef<number>(0)
  const saveTimerRef = useRef<number | null>(null)
  const progressTimerRef = useRef<number | null>(null)
  const zenTimerRef = useRef<number | null>(null)
  const pendingCloseTimersRef = useRef<Map<string, number>>(new Map())
  const lastAndroidBackAtRef = useRef<number>(0)
  const androidBackHandlerRef = useRef<() => void>(() => {})
  const volumeKeyHandlerRef = useRef<(direction: 'up' | 'down') => void>(() => {})
  const activeChapterRef = useRef<ChapterContent | null>(null)
  const chaptersRef = useRef<ChapterSummary[]>([])
  chaptersRef.current = chapters
  const currentPageRef = useRef<number>(0)
  currentPageRef.current = currentPage
  const lastScrollRatioRef = useRef<number>(0)
  const prevActiveChapterIdRef = useRef<string>('')
  const windowLockedRef = useRef<boolean>(false)
  windowLockedRef.current = isMaximized || isFullscreen || platformInfo.isMobile
  const handleOpenResultRef = useRef<(res: OpenResult | null) => void>(() => {})
  const closeTempChaptersRef = useRef<(keepPaths: string[]) => Promise<void>>(async () => {})
  const pushToastRef = useRef<
    (
      message: string,
      kind?: ToastMessage['kind'],
      options?: { actionLabel?: string; onAction?: () => void; durationMs?: number },
    ) => void
  >(() => {})
  const openFailedMsgRef = useRef<string>('')
  const pdfCoverAttemptedRef = useRef<Set<string>>(new Set())
  const historyRef = useRef<HistoryEntry[]>([])
  historyRef.current = history
  const intentLoadingRef = useRef<boolean>(false)
  const latestProgressRef = useRef<{
    path: string
    title: string
    sourceType: string
    page: number
    totalPages: number
    ratio: number
  } | null>(null)
  const librarySeqRef = useRef<number>(0)
  const libraryCurrentDirRef = useRef<string>('')
  libraryCurrentDirRef.current = libraryCurrentDir

  const t = useMemo(() => getTranslations(settings.language), [settings.language])
  const standaloneBrowser = !isWailsEnv()
  const isAndroid = platformInfo.os === 'android'
  const isMobileViewport = platformInfo.isMobile || isNarrowViewport
  const effectiveSidebarOpen = isMobileViewport
    ? mobileSidebarOpen && !isFullscreen
    : settings.sidebarOpen && !isFullscreen
  const sidebarSwipe = useSidebarSwipe({
    enabled:
      (isAndroid || platformInfo.isMobile) &&
      !effectiveSidebarOpen &&
      !settingsOpen &&
      !thumbnailsOpen &&
      activeModal === 'none' &&
      (!activeChapter || settings.readerMode === 'webtoon'),
    isRTL: settings.language === 'fa',
    onOpenSidebar: () => setMobileSidebarOpen(true),
    onOpenSettings: () => setSettingsOpen(true),
  })

  useEffect(() => {
    if (!activeChapter || !isMobileViewport) {
      setMobileHudHidden(false)
    }
  }, [activeChapter, isMobileViewport])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(max-width: 767px)')
    const syncViewport = () => setIsNarrowViewport(mq.matches)
    syncViewport()
    mq.addEventListener('change', syncViewport)
    window.addEventListener('resize', syncViewport)
    return () => {
      mq.removeEventListener('change', syncViewport)
      window.removeEventListener('resize', syncViewport)
    }
  }, [])

  useEffect(() => {
    activeChapterRef.current = activeChapter
  }, [activeChapter])

  const cancelPendingCloseTimer = useCallback((chapterId: string) => {
    const timerId = pendingCloseTimersRef.current.get(chapterId)
    if (timerId !== undefined) {
      window.clearTimeout(timerId)
      pendingCloseTimersRef.current.delete(chapterId)
    }
  }, [])

  const clearAllPendingCloseTimers = useCallback(() => {
    pendingCloseTimersRef.current.forEach((timerId) => window.clearTimeout(timerId))
    pendingCloseTimersRef.current.clear()
  }, [])

  const pushToast = useCallback(
    (
      message: string,
      kind: ToastMessage['kind'] = 'info',
      options?: { actionLabel?: string; onAction?: () => void; durationMs?: number },
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setToasts((prev) => [
        ...prev.slice(-3),
        {
          id,
          kind,
          message,
          actionLabel: options?.actionLabel,
          onAction: options?.onAction,
        },
      ])
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id))
      }, options?.durationMs ?? (options?.actionLabel ? 4500 : 3400))
    },
    [],
  )

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id))
  }, [])

  // Sync HTML attributes for theme, glassmorphism, Android class, and LTR/RTL direction
  useEffect(() => {
    const root = document.documentElement
    if (settings.theme === 'light') {
      root.classList.remove('dark', 'amoled')
    } else if (settings.theme === 'amoled') {
      root.classList.add('dark', 'amoled')
    } else {
      root.classList.remove('amoled')
      root.classList.add('dark')
    }
    root.classList.toggle('no-glass', !settings.glassmorphism)
    root.classList.toggle('android', isAndroid)
    root.lang = settings.language
    root.dir = settings.language === 'fa' ? 'rtl' : 'ltr'
  }, [settings.theme, settings.language, settings.glassmorphism, isAndroid])

  // Seed Android edge-to-edge safe-area insets synchronously on mount
  useEffect(() => {
    if (!isAndroid) return
    const insets = api.android.getSafeInsets()
    const rootStyle = document.documentElement.style
    if (insets.top > 0) rootStyle.setProperty('--koma-safe-top', `${insets.top}px`)
    if (insets.bottom > 0) rootStyle.setProperty('--koma-safe-bottom', `${insets.bottom}px`)
    if (insets.left > 0) rootStyle.setProperty('--koma-safe-left', `${insets.left}px`)
    if (insets.right > 0) rootStyle.setProperty('--koma-safe-right', `${insets.right}px`)
  }, [isAndroid])

  // Synchronize Android system bars, wake lock, orientation, and hardware volume paging
  useEffect(() => {
    if (!isAndroid) return
    api.android.setKeepAwake(Boolean(settings.keepScreenOn && activeChapter))
    api.android.setOrientationLock(settings.orientationLock)
    api.android.setSystemUi(
      settings.theme,
      Boolean(activeChapter && settings.immersiveMode && mobileHudHidden),
    )
    api.android.setVolumeKeyPaging(
      Boolean(
        settings.volumeKeyPaging &&
          activeChapter &&
          activeModal === 'none' &&
          !settingsOpen &&
          !thumbnailsOpen,
      ),
    )
  }, [
    isAndroid,
    activeChapter,
    settings.keepScreenOn,
    settings.orientationLock,
    settings.theme,
    settings.immersiveMode,
    settings.volumeKeyPaging,
    mobileHudHidden,
    activeModal,
    settingsOpen,
    thumbnailsOpen,
  ])

  // Flush any pending progress update immediately
  const flushProgress = useCallback(() => {
    if (progressTimerRef.current !== null) {
      window.clearTimeout(progressTimerRef.current)
      progressTimerRef.current = null
    }
    const p = latestProgressRef.current
    if (!p) return
    latestProgressRef.current = null
    void api
      .updateProgress(p.path, p.title, p.sourceType, p.page, p.totalPages, p.ratio)
      .then(() => api.getHistory().then(setHistory))
      .catch(() => {})
  }, [])

  const refreshHistory = useCallback(() => {
    void api
      .getHistory()
      .then(setHistory)
      .catch(() => {})
  }, [])

  const scanLibraryDir = useCallback(
    async (dirPath: string) => {
      if (isAndroid) return
      const seq = ++librarySeqRef.current
      setLibraryLoading(true)
      setLibraryCurrentDir(dirPath)
      try {
        const res = await api.scanLibrary(dirPath)
        if (seq !== librarySeqRef.current) return
        setLibraryScan(res)
      } catch {
        // ignore transient errors
      } finally {
        if (seq === librarySeqRef.current) {
          setLibraryLoading(false)
        }
      }
    },
    [isAndroid],
  )

  const handleAddLibraryRoot = useCallback(async () => {
    if (isAndroid && api.android.hasLibraryBridge()) {
      setActiveModal('library')
      return
    }
    const prevCount = settings.libraryRoots.length
    const nextRoots = await api.addLibraryRootDialog().catch(() => settings.libraryRoots)
    setSettings((prev) => ({ ...prev, libraryRoots: nextRoots }))
    if (nextRoots.length > prevCount) {
      pushToast(t.library.folderAdded, 'success')
    }
    await scanLibraryDir(libraryCurrentDirRef.current)
  }, [
    isAndroid,
    pushToast,
    scanLibraryDir,
    settings.libraryRoots,
    t.library.folderAdded,
  ])

  const handleRemoveLibraryRoot = useCallback(
    async (rootPath: string) => {
      const nextRoots = await api.removeLibraryRoot(rootPath).catch(() => settings.libraryRoots)
      setSettings((prev) => ({ ...prev, libraryRoots: nextRoots }))
      const norm = (p: string) => p.replace(/[\\/]+$/, '').toLowerCase()
      const cur = norm(libraryCurrentDirRef.current)
      const rm = norm(rootPath)
      const nextDir =
        cur === rm || cur.startsWith(`${rm}\\`) || cur.startsWith(`${rm}/`)
          ? ''
          : libraryCurrentDirRef.current
      pushToast(t.library.folderRemoved, 'info')
      await scanLibraryDir(nextDir)
    },
    [pushToast, scanLibraryDir, settings.libraryRoots, t.library.folderRemoved],
  )

  const handlePdfCoverSaved = useCallback(
    (coverTarget: string, coverUrl: string) => {
      setLibraryScan((prev) => ({
        ...prev,
        entries: prev.entries.map((item) =>
          item.coverTarget === coverTarget
            ? { ...item, coverUrl, needsPdfCover: false }
            : item,
        ),
      }))
      refreshHistory()
    },
    [refreshHistory],
  )

  const handleOpenResult = useCallback(
    (res: OpenResult | null) => {
      if (!res) return
      if (res.errors && res.errors.length > 0) {
        res.errors.forEach((err) => pushToast(err, 'error'))
      }
      if (res.active) {
        cancelPendingCloseTimer(res.active.chapter.id)
      }
      if (Array.isArray(res.chapters)) {
        setChapters(
          res.chapters.filter((c) => !pendingCloseTimersRef.current.has(c.id)),
        )
      }
      if (res.active) {
        setLibraryOpen(false)
        flushProgress()
        setAutoScrollPlaying(false)
        setActiveChapter(res.active)
        const maxIdx = Math.max(0, res.active.pages.length - 1)
        const restoredPage = Math.max(
          0,
          Math.min(maxIdx, res.active.chapter.lastPage || 0),
        )
        setCurrentPage(restoredPage)
        refreshHistory()
      } else if (res.chapters && res.chapters.length > 0 && !activeChapterRef.current) {
        const visible = res.chapters.filter(
          (c) => !pendingCloseTimersRef.current.has(c.id),
        )
        if (visible.length > 0) {
          void api.activateChapter(visible[0].id).then((content) => {
            if (content) {
              setActiveChapter(content)
              setCurrentPage(
                Math.max(
                  0,
                  Math.min(content.pages.length - 1, content.chapter.lastPage || 0),
                ),
              )
            }
          })
        }
      }
    },
    [cancelPendingCloseTimer, flushProgress, pushToast, refreshHistory],
  )

  const closePreviousTempChapters = useCallback(
    async (keepPaths: string[]) => {
      const keepSet = new Set(keepPaths.map((p) => p.trim()))
      const stale = chaptersRef.current.filter(
        (c) => isTempStagedPath(c.path) && !keepSet.has(c.path.trim()),
      )
      if (stale.length === 0) return
      const staleIds = new Set(stale.map((c) => c.id))
      stale.forEach((c) => cancelPendingCloseTimer(c.id))
      await Promise.all(stale.map((c) => api.closeChapter(c.id).catch(() => {})))
      setChapters((prev) => prev.filter((c) => !staleIds.has(c.id)))
      if (
        activeChapterRef.current &&
        staleIds.has(activeChapterRef.current.chapter.id)
      ) {
        setActiveChapter(null)
        setCurrentPage(0)
      }
    },
    [cancelPendingCloseTimer],
  )

  useEffect(() => {
    handleOpenResultRef.current = handleOpenResult
  }, [handleOpenResult])

  useEffect(() => {
    closeTempChaptersRef.current = closePreviousTempChapters
  }, [closePreviousTempChapters])

  useEffect(() => {
    const nextId = activeChapter?.chapter.id || ''
    const prevId = prevActiveChapterIdRef.current
    if (prevId && prevId !== nextId) {
      pdfEngine.closeChapter(prevId)
    }
    if (prevId !== nextId) {
      lastScrollRatioRef.current = activeChapterRef.current?.chapter.lastScrollRatio || 0
    }
    prevActiveChapterIdRef.current = nextId
  }, [activeChapter?.chapter.id])

  useEffect(() => {
    pushToastRef.current = pushToast
  }, [pushToast])

  useEffect(() => {
    openFailedMsgRef.current = t.toasts.openFailed
  }, [t.toasts.openFailed])

  // Initial Hydration + Wails File Drop Event Listener
  useEffect(() => {
    let mounted = true
    Promise.all([
      api.getPlatformInfo(),
      api.getSettings(),
      api.getAppInfo(),
      api.getHistory(),
    ])
      .then(([loadedPlatform, loadedSettings, loadedInfo, loadedHistory]) => {
        if (!mounted) return
        setPlatformInfo(loadedPlatform)
        setSettings(loadedSettings)
        setAppInfo(loadedInfo)
        setHistory(loadedHistory)
        if (loadedPlatform.os === 'android') {
          const initialBattery = api.android.getBatteryInfo()
          if (initialBattery) setBatteryInfo(initialBattery)
        } else if (loadedSettings.libraryRoots.length > 0) {
          void api
            .scanLibrary('')
            .then((scanRes) => {
              if (mounted) setLibraryScan(scanRes)
            })
            .catch(() => {})
        }
      })
      .catch(() => {})

    void api
      .windowIsMaximised()
      .then((max) => {
        if (mounted) setIsMaximized(max)
      })
      .catch(() => {})

    const unlistenFileDrop = api.registerFileDrop(() => {
      dragDepthRef.current = 0
      setIsDraggingFiles(false)
    })

    const unlistenDrop = api.onFilesDropped((result) => {
      dragDepthRef.current = 0
      setIsDraggingFiles(false)
      handleOpenResultRef.current(result)
    })

    let intentChain = Promise.resolve()
    const drainPendingIntentFiles = () => {
      intentChain = intentChain.then(async () => {
        if (!mounted) return
        const pending = api.consumePendingOpenFiles()
        if (pending.errors.length > 0) {
          pending.errors.forEach((err) => pushToastRef.current(err, 'error'))
        }
        if (pending.paths.length > 0) {
          intentLoadingRef.current = false
          setMobileSidebarOpen(false)
          setSettingsOpen(false)
          setThumbnailsOpen(false)
          setActiveModal('none')
          setIsLoadingChapter(true)
          try {
            await closeTempChaptersRef.current(pending.paths)
            const res = await api.openPaths(pending.paths)
            if (mounted) handleOpenResultRef.current(res)
          } catch {
            if (mounted) pushToastRef.current(openFailedMsgRef.current, 'error')
          } finally {
            if (mounted && !intentLoadingRef.current) {
              setIsLoadingChapter(false)
            }
          }
        } else if (pending.loading) {
          intentLoadingRef.current = true
          setIsLoadingChapter(true)
        } else if (intentLoadingRef.current) {
          intentLoadingRef.current = false
          setIsLoadingChapter(false)
        }
      })
    }

    const unlistenIntentFiles = api.onIntentFiles(drainPendingIntentFiles)
    drainPendingIntentFiles()

    const unlistenOpenProgress = api.onOpenProgress((ev) => {
      if (!mounted) return
      if (ev.stage === 'done') {
        setOpenProgress(null)
      } else {
        setOpenProgress(ev)
      }
    })

    const unlistenAndroidBack = api.android.onBack(() => {
      if (mounted) androidBackHandlerRef.current()
    })

    const unlistenVolumeKey = api.android.onVolumeKey((dir) => {
      if (mounted) volumeKeyHandlerRef.current(dir)
    })

    const unlistenBattery = api.android.onBattery((info) => {
      if (mounted) setBatteryInfo(info)
    })

    const unlistenCoverReady = api.onCoverReady((ev) => {
      if (!mounted) return
      refreshHistory()
      setLibraryScan((prev) => ({
        ...prev,
        entries: prev.entries.map((item) =>
          item.path === ev.path || item.coverTarget === ev.path
            ? { ...item, coverUrl: ev.coverUrl, needsPdfCover: false }
            : item,
        ),
      }))
      setChapters((prev) =>
        prev.map((c) => (c.path === ev.path && !c.coverUrl ? { ...c, coverUrl: ev.coverUrl } : c)),
      )
      setActiveChapter((prev) => {
        if (!prev) return prev
        let changed = false
        const chapter =
          prev.chapter.path === ev.path && !prev.chapter.coverUrl
            ? ((changed = true), { ...prev.chapter, coverUrl: ev.coverUrl })
            : prev.chapter
        const siblings = prev.siblings.map((s) =>
          s.path === ev.path && !s.coverUrl
            ? ((changed = true), { ...s, coverUrl: ev.coverUrl })
            : s,
        )
        return changed ? { ...prev, chapter, siblings } : prev
      })
    })

    let resizeTimer: number | null = null
    const handleResize = () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer)
      resizeTimer = window.setTimeout(() => {
        void api
          .windowIsMaximised()
          .then(setIsMaximized)
          .catch(() => {})
      }, 150)
    }
    window.addEventListener('resize', handleResize)
    const handleUnload = () => {
      flushProgress()
      clearAllPendingCloseTimers()
    }
    window.addEventListener('beforeunload', handleUnload)

    return () => {
      mounted = false
      unlistenFileDrop()
      unlistenDrop()
      unlistenIntentFiles()
      unlistenOpenProgress()
      unlistenAndroidBack()
      unlistenVolumeKey()
      unlistenBattery()
      unlistenCoverReady()
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('beforeunload', handleUnload)
      if (resizeTimer !== null) window.clearTimeout(resizeTimer)
      clearAllPendingCloseTimers()
    }
  }, [clearAllPendingCloseTimers, flushProgress, refreshHistory])

  // Refresh Library entries when opening Library view or switching to Sidebar Library tab
  useEffect(() => {
    if (isAndroid) return
    if (libraryOpen || (effectiveSidebarOpen && sidebarTab === 'library')) {
      void scanLibraryDir(libraryCurrentDirRef.current)
    }
  }, [isAndroid, libraryOpen, effectiveSidebarOpen, sidebarTab, scanLibraryDir])

  // Sync Wails v3 frameless resizable state when maximized/fullscreen/mobile
  useEffect(() => {
    const locked = isMaximized || isFullscreen || platformInfo.isMobile
    ;(window as WailsInternalWindow)._wails?.setResizable?.(!locked)
  }, [isMaximized, isFullscreen, platformInfo.isMobile])

  // Prevent Wails v3 resize border from hijacking TitleBar buttons or locked window states
  useEffect(() => {
    if (platformInfo.isMobile) return

    const guardWailsPointer = (e: MouseEvent, allowEnable: boolean) => {
      const setResizable = (window as WailsInternalWindow)._wails?.setResizable
      if (!setResizable) return
      if (windowLockedRef.current || isProtectedInteractiveTarget(e.target)) {
        setResizable(false)
      } else if (allowEnable) {
        setResizable(true)
      }
    }

    const handleMouseDownCapture = (e: MouseEvent) => guardWailsPointer(e, false)
    const handleMouseMoveBubble = (e: MouseEvent) => guardWailsPointer(e, true)

    window.addEventListener('mousedown', handleMouseDownCapture, { capture: true })
    window.addEventListener('mousemove', handleMouseMoveBubble)
    window.addEventListener('mouseover', handleMouseMoveBubble)
    return () => {
      window.removeEventListener('mousedown', handleMouseDownCapture, { capture: true })
      window.removeEventListener('mousemove', handleMouseMoveBubble)
      window.removeEventListener('mouseover', handleMouseMoveBubble)
    }
  }, [platformInfo.isMobile])

  // HTML5 Drag & Drop visual overlay (+ browser-only fallback drop)
  useEffect(() => {
    const hasFiles = (e: DragEvent) => {
      const dt = e.dataTransfer
      if (!dt) return false
      if (dt.types && Array.from(dt.types).includes('Files')) return true
      if (dt.files && dt.files.length > 0) return true
      if (dt.items && Array.from(dt.items).some((item) => item.kind === 'file')) return true
      return false
    }

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy'
      }
      dragDepthRef.current += 1
      setIsDraggingFiles(true)
    }

    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy'
      }
    }

    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
      if (dragDepthRef.current === 0) {
        setIsDraggingFiles(false)
      }
    }

    const onDrop = (e: DragEvent) => {
      e.preventDefault()
      dragDepthRef.current = 0
      setIsDraggingFiles(false)
      if (standaloneBrowser && e.dataTransfer?.files?.length) {
        const res = createBrowserFilesResult(Array.from(e.dataTransfer.files))
        handleOpenResult(res)
      }
    }

    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [standaloneBrowser, handleOpenResult])

  // Debounced Settings Persistence
  const scheduleSaveSettings = useCallback(
    (next: ReaderSettings, delayMs = 220) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
      }
      saveTimerRef.current = window.setTimeout(() => {
        void api.saveSettings(next).catch(() => {})
      }, delayMs)
    },
    [],
  )

  const updateSettings = useCallback(
    (patch: Partial<ReaderSettings>) => {
      setSettings((prev) => {
        const next: ReaderSettings = { ...prev, ...patch }
        scheduleSaveSettings(next)
        return next
      })
    },
    [scheduleSaveSettings],
  )

  const updateFilters = useCallback(
    (patch: Partial<ImageFilters>) => {
      setSettings((prev) => {
        const next: ReaderSettings = {
          ...prev,
          filters: { ...prev.filters, ...patch },
        }
        scheduleSaveSettings(next, 180)
        return next
      })
    },
    [scheduleSaveSettings],
  )

  // Refresh sibling list if user toggles autoDiscoverSiblings while reading
  const prevAutoDiscoverRef = useRef(settings.autoDiscoverSiblings)
  useEffect(() => {
    if (prevAutoDiscoverRef.current === settings.autoDiscoverSiblings) return
    prevAutoDiscoverRef.current = settings.autoDiscoverSiblings
    if (!activeChapter) return
    const timer = window.setTimeout(() => {
      void api.saveSettings(settings).then(() =>
        api.activateChapter(activeChapter.chapter.id).then((updated) => {
          if (updated) setActiveChapter(updated)
        }),
      )
    }, 260)
    return () => window.clearTimeout(timer)
  }, [settings, activeChapter])

  // Zen Fullscreen auto-hide behavior on cursor idle
  const pokeZenHud = useCallback(
    (clientY?: number) => {
      if (!isFullscreen) return
      setZenVisible(true)
      if (zenTimerRef.current !== null) window.clearTimeout(zenTimerRef.current)
      // Keep visible while cursor is parked in top bar or bottom HUD hot-zones
      if (
        typeof clientY === 'number' &&
        (clientY < 56 || clientY > window.innerHeight - 110)
      ) {
        return
      }
      if (settingsOpen || thumbnailsOpen || activeModal !== 'none') return
      zenTimerRef.current = window.setTimeout(() => {
        setZenVisible(false)
      }, 2400)
    },
    [isFullscreen, settingsOpen, thumbnailsOpen, activeModal],
  )

  useEffect(() => {
    if (!isFullscreen) {
      setZenVisible(true)
      setZenBannerVisible(false)
      if (zenTimerRef.current !== null) window.clearTimeout(zenTimerRef.current)
      return
    }
    setZenVisible(true)
    setZenBannerVisible(true)
    const bannerTimer = window.setTimeout(() => setZenBannerVisible(false), 2600)
    zenTimerRef.current = window.setTimeout(() => setZenVisible(false), 2600)

    const onMouseMove = (e: MouseEvent) => pokeZenHud(e.clientY)
    window.addEventListener('mousemove', onMouseMove, { passive: true })
    return () => {
      window.clearTimeout(bannerTimer)
      if (zenTimerRef.current !== null) window.clearTimeout(zenTimerRef.current)
      window.removeEventListener('mousemove', onMouseMove)
    }
  }, [isFullscreen, pokeZenHud])

  // Probe PDF page geometry, sync metadata back to Go, and ensure cover thumbnail
  const activePdfId =
    activeChapter?.chapter.sourceType === 'pdf' ? activeChapter.chapter.id : ''
  const activePdfSize =
    activeChapter?.chapter.sourceType === 'pdf' ? activeChapter.chapter.sizeBytes : 0
  const activePdfPath =
    activeChapter?.chapter.sourceType === 'pdf' ? activeChapter.chapter.path : ''

  useEffect(() => {
    if (!activePdfId) {
      setIsProbingPdf(false)
      return
    }
    const snap = activeChapterRef.current
    if (!snap || snap.chapter.id !== activePdfId || snap.chapter.sourceType !== 'pdf') {
      return
    }

    let cancelled = false

    const ensurePdfCover = async () => {
      if (!activePdfPath || pdfCoverAttemptedRef.current.has(activePdfPath)) return
      pdfCoverAttemptedRef.current.add(activePdfPath)
      const hasCover = Boolean(
        historyRef.current.find((h) => h.path === activePdfPath)?.coverUrl,
      )
      if (hasCover) return
      const b64 = await pdfEngine.renderCoverBase64(activePdfId, activePdfSize)
      if (!b64 || cancelled) return
      await api.saveChapterCover(activePdfPath, b64).catch(() => {})
      if (!cancelled) {
        refreshHistory()
      }
    }

    const hadPages = snap.pages.length > 0
    const missingAnyDims = !hadPages || snap.pages.some((p) => p.width <= 0 || p.height <= 0)
    if (!missingAnyDims) {
      setIsProbingPdf(false)
      void ensurePdfCover()
      return
    }

    setIsProbingPdf(true)
    const centerPage = snap.chapter.lastPage || 0
    void pdfEngine
      .openAndProbePages(
        activePdfId,
        activePdfSize,
        snap.pages,
        centerPage,
        (updates) => {
          if (cancelled || updates.length === 0) return
          const updateMap = new Map(updates.map((u) => [u.index, u]))
          setActiveChapter((prev) => {
            if (!prev || prev.chapter.id !== activePdfId) return prev
            let changed = false
            const nextPages = prev.pages.map((p) => {
              const u = updateMap.get(p.index)
              if (!u || (p.width === u.width && p.height === u.height)) return p
              changed = true
              return { ...p, width: u.width, height: u.height }
            })
            return changed ? { ...prev, pages: nextPages } : prev
          })
        },
        (allDims) => {
          if (cancelled) return
          void api.setPdfMetadata(activePdfId, allDims).catch(() => {})
        },
      )
      .then(({ numPages, pages }) => {
        if (cancelled) return
        setIsProbingPdf(false)
        setActiveChapter((prev) => {
          if (!prev || prev.chapter.id !== activePdfId) return prev
          return {
            ...prev,
            chapter: { ...prev.chapter, pageCount: numPages },
            pages,
          }
        })
        setChapters((prev) =>
          prev.map((c) => (c.id === activePdfId ? { ...c, pageCount: numPages } : c)),
        )
        if (!hadPages && numPages > 0) {
          const restored = Math.max(
            0,
            Math.min(numPages - 1, snap.chapter.lastPage || 0),
          )
          setCurrentPage(restored)
        }
        void ensurePdfCover()
      })
      .catch((err) => {
        if (cancelled) return
        setIsProbingPdf(false)
        const msg = String((err as { name?: string; message?: string })?.name || err || '')
        const isPassword = /password/i.test(msg)
        pushToastRef.current(
          isPassword ? t.toasts.pdfPasswordProtected : t.toasts.pdfOpenFailed,
          'error',
        )
      })

    return () => {
      cancelled = true
    }
  }, [activePdfId, activePdfSize, activePdfPath, refreshHistory, t.toasts.pdfPasswordProtected, t.toasts.pdfOpenFailed])

  const pdfWarmWidthPx = useMemo(() => {
    if (activeChapter?.chapter.sourceType !== 'pdf') return undefined
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2.5)
    const avail = typeof window !== 'undefined' ? Math.max(320, window.innerWidth - 32) : 960
    const colW =
      settings.maxContentWidth > 0 && settings.maxContentWidth < 1800
        ? Math.min(avail, settings.maxContentWidth)
        : avail
    const scale = settings.fitMode === 'custom' ? settings.zoom / 100 : 1
    return Math.round(colW * scale * dpr)
  }, [activeChapter?.chapter.sourceType, settings.maxContentWidth, settings.fitMode, settings.zoom])

  // Smart Preloading + Go Prefetching
  useImagePreloader(activeChapter, currentPage, chapters, pdfWarmWidthPx)

  const closeFinishedTempChapter = useCallback(
    async (
      prev: ChapterContent | null,
      pageIdx: number,
      scrollRatio: number,
      nextChapterId?: string,
    ) => {
      if (!prev || prev.chapter.id === nextChapterId) return
      if (
        !isTempStagedPath(prev.chapter.path) ||
        !hasFinishedChapter(prev, pageIdx, scrollRatio, settings.readerMode)
      ) {
        return
      }
      await api.closeChapter(prev.chapter.id).catch(() => {})
      setChapters((list) => list.filter((c) => c.id !== prev.chapter.id))
    },
    [settings.readerMode],
  )

  // Chapter Activation & Switching
  const selectChapter = useCallback(
    async (chapterId: string) => {
      cancelPendingCloseTimer(chapterId)
      setLibraryOpen(false)
      if (activeChapterRef.current?.chapter.id === chapterId) return
      const prev = activeChapterRef.current
      const prevPage = currentPageRef.current
      const prevRatio = lastScrollRatioRef.current
      flushProgress()
      setAutoScrollPlaying(false)
      setIsLoadingChapter(true)
      try {
        const content = await api.activateChapter(chapterId)
        if (content) {
          setActiveChapter(content)
          const maxIdx = Math.max(0, content.pages.length - 1)
          const targetPage = Math.max(
            0,
            Math.min(maxIdx, content.chapter.lastPage || 0),
          )
          setCurrentPage(targetPage)
          refreshHistory()
          await closeFinishedTempChapter(prev, prevPage, prevRatio, content.chapter.id)
        }
      } catch {
        pushToast(t.toasts.openFailed, 'error')
      } finally {
        setIsLoadingChapter(false)
      }
    },
    [
      cancelPendingCloseTimer,
      closeFinishedTempChapter,
      flushProgress,
      pushToast,
      refreshHistory,
      t.toasts.openFailed,
    ],
  )

  const openSibling = useCallback(
    async (path: string) => {
      setLibraryOpen(false)
      const prev = activeChapterRef.current
      const prevPage = currentPageRef.current
      const prevRatio = lastScrollRatioRef.current
      flushProgress()
      setAutoScrollPlaying(false)
      setIsLoadingChapter(true)
      try {
        const res = await api.openSiblingChapter(path)
        handleOpenResult(res)
        if (res?.active) {
          await closeFinishedTempChapter(prev, prevPage, prevRatio, res.active.chapter.id)
        }
      } catch {
        pushToast(t.toasts.openFailed, 'error')
      } finally {
        setIsLoadingChapter(false)
      }
    },
    [closeFinishedTempChapter, flushProgress, handleOpenResult, pushToast, t.toasts.openFailed],
  )

  const closeChapter = useCallback(
    async (chapterId: string) => {
      const currentList = chaptersRef.current
      const idx = currentList.findIndex((c) => c.id === chapterId)
      if (idx === -1) return
      const targetSummary = currentList[idx]
      const remaining = currentList.filter((c) => c.id !== chapterId)
      const wasActive = activeChapterRef.current?.chapter.id === chapterId

      cancelPendingCloseTimer(chapterId)
      if (wasActive) {
        flushProgress()
        setAutoScrollPlaying(false)
      }

      setChapters(remaining)
      if (wasActive) {
        if (remaining.length === 0) {
          setThumbnailsOpen(false)
          setActiveChapter(null)
          setCurrentPage(0)
        } else {
          const nextTarget = remaining[Math.min(idx, remaining.length - 1)]
          void selectChapter(nextTarget.id)
        }
      }

      const timerId = window.setTimeout(() => {
        pendingCloseTimersRef.current.delete(chapterId)
        void api.closeChapter(chapterId).catch(() => {})
      }, 4500)
      pendingCloseTimersRef.current.set(chapterId, timerId)

      pushToast(
        interpolate(t.sidebar.closedChapterToast, { title: targetSummary.title }),
        'info',
        {
          actionLabel: t.sidebar.undoClose,
          durationMs: 4500,
          onAction: () => {
            cancelPendingCloseTimer(chapterId)
            setChapters((prev) => {
              if (prev.some((c) => c.id === chapterId)) return prev
              const copy = [...prev]
              copy.splice(Math.min(idx, copy.length), 0, targetSummary)
              return copy
            })
            if (!activeChapterRef.current || wasActive) {
              void selectChapter(chapterId)
            }
            pushToast(
              interpolate(t.toasts.restoredChapter, { title: targetSummary.title }),
              'success',
            )
          },
        },
      )
    },
    [
      cancelPendingCloseTimer,
      flushProgress,
      pushToast,
      selectChapter,
      t.sidebar.closedChapterToast,
      t.sidebar.undoClose,
      t.toasts.restoredChapter,
    ],
  )

  const closeOtherChapters = useCallback(
    async (keepId: string) => {
      const toClose = chapters.filter((c) => c.id !== keepId)
      const pendingExtras = Array.from(pendingCloseTimersRef.current.keys()).filter(
        (id) => id !== keepId,
      )
      pendingExtras.forEach((id) => cancelPendingCloseTimer(id))
      const uniqueIds = Array.from(
        new Set([...toClose.map((c) => c.id), ...pendingExtras]),
      )
      await Promise.all(uniqueIds.map((id) => api.closeChapter(id).catch(() => {})))
      setChapters((prev) => prev.filter((c) => c.id === keepId))
    },
    [cancelPendingCloseTimer, chapters],
  )

  const closeAllChapters = useCallback(async () => {
    clearAllPendingCloseTimers()
    flushProgress()
    setAutoScrollPlaying(false)
    await api.closeAllChapters().catch(() => {})
    setThumbnailsOpen(false)
    setChapters([])
    setActiveChapter(null)
    setCurrentPage(0)
  }, [clearAllPendingCloseTimers, flushProgress])

  // Seamless Prev / Next Chapter resolution across both Open Chapters & Folder Siblings
  const { prevTarget, nextTarget } = useMemo(() => {
    if (!activeChapter) return { prevTarget: null, nextTarget: null }
    const activeId = activeChapter.chapter.id
    const openIdx = chapters.findIndex((c) => c.id === activeId)
    const siblings = activeChapter.siblings || []
    const sibIdx = siblings.findIndex((s) => s.isCurrent)
    const hasZipNeighbors = sibIdx >= 0 && activeChapter.chapter.path.startsWith('koma-zip://')

    type NavTarget =
      | { kind: 'open'; id: string; title: string }
      | { kind: 'sibling'; path: string; title: string }
      | null

    const resolve = (delta: -1 | 1): NavTarget => {
      const nextSib = sibIdx >= 0 ? siblings[sibIdx + delta] : undefined
      if (hasZipNeighbors) {
        if (!nextSib) return null
        const open = chapters.find((chapter) => chapter.path === nextSib.path)
        return open
          ? { kind: 'open', id: open.id, title: open.title }
          : { kind: 'sibling', path: nextSib.path, title: nextSib.title }
      }

      const nextOpen =
        openIdx >= 0 &&
        openIdx + delta >= 0 &&
        openIdx + delta < chapters.length
          ? chapters[openIdx + delta]
          : null

      if (nextOpen) {
        return { kind: 'open', id: nextOpen.id, title: nextOpen.title }
      }
      if (nextSib) {
        return { kind: 'sibling', path: nextSib.path, title: nextSib.title }
      }
      return null
    }

    return {
      prevTarget: resolve(-1),
      nextTarget: resolve(1),
    }
  }, [activeChapter, chapters])

  const goPrevChapter = useCallback(() => {
    if (!prevTarget) return
    if (prevTarget.kind === 'open') {
      void selectChapter(prevTarget.id)
    } else {
      void openSibling(prevTarget.path)
    }
  }, [prevTarget, selectChapter, openSibling])

  const goNextChapter = useCallback(() => {
    if (!nextTarget) return
    if (nextTarget.kind === 'open') {
      void selectChapter(nextTarget.id)
    } else {
      void openSibling(nextTarget.path)
    }
  }, [nextTarget, selectChapter, openSibling])

  // Progress tracking
  const handlePageChange = useCallback(
    (pageIndex: number, ratio: number) => {
      if (!activeChapter) return
      const clamped = Math.max(
        0,
        Math.min(activeChapter.pages.length - 1, pageIndex),
      )
      lastScrollRatioRef.current = ratio
      setCurrentPage(clamped)

      const ch = activeChapter.chapter
      setChapters((prev) =>
        prev.map((item) =>
          item.id === ch.id
            ? { ...item, lastPage: clamped, lastScrollRatio: ratio }
            : item,
        ),
      )

      latestProgressRef.current = {
        path: ch.path,
        title: ch.title,
        sourceType: ch.sourceType,
        page: clamped,
        totalPages: activeChapter.pages.length,
        ratio,
      }

      if (progressTimerRef.current !== null) {
        window.clearTimeout(progressTimerRef.current)
      }
      progressTimerRef.current = window.setTimeout(() => {
        flushProgress()
      }, 450)
    },
    [activeChapter, flushProgress],
  )

  const jumpToPage = useCallback(
    (pageIndex: number) => {
      if (!activeChapter || activeChapter.pages.length === 0) return
      const clamped = Math.max(
        0,
        Math.min(activeChapter.pages.length - 1, pageIndex),
      )
      const ratio =
        activeChapter.pages.length > 1
          ? clamped / (activeChapter.pages.length - 1)
          : 0
      handlePageChange(clamped, ratio)
      if (settings.readerMode === 'webtoon') {
        viewportRef.current?.scrollToPage(clamped, 'smooth')
      }
    },
    [activeChapter, handlePageChange, settings.readerMode],
  )

  const handleNextPage = useCallback(() => {
    if (!activeChapter) return
    if (settings.readerMode === 'double' && viewportRef.current) {
      const target = viewportRef.current.stepSpread(1)
      if (target !== currentPage) {
        jumpToPage(target)
        return
      }
      if (nextTarget) goNextChapter()
      return
    }
    if (currentPage < activeChapter.pages.length - 1) {
      jumpToPage(currentPage + 1)
    } else if (nextTarget) {
      goNextChapter()
    }
  }, [
    activeChapter,
    settings.readerMode,
    currentPage,
    jumpToPage,
    nextTarget,
    goNextChapter,
  ])

  const handlePrevPage = useCallback(() => {
    if (!activeChapter) return
    if (settings.readerMode === 'double' && viewportRef.current) {
      const target = viewportRef.current.stepSpread(-1)
      if (target !== currentPage) {
        jumpToPage(target)
        return
      }
      if (prevTarget) goPrevChapter()
      return
    }
    if (currentPage > 0) {
      jumpToPage(currentPage - 1)
    } else if (prevTarget) {
      goPrevChapter()
    }
  }, [
    activeChapter,
    settings.readerMode,
    currentPage,
    jumpToPage,
    prevTarget,
    goPrevChapter,
  ])

  // Auto-Scroll hook
  useAutoScroll({
    enabled: Boolean(activeChapter && settings.readerMode === 'webtoon'),
    isPlaying: autoScrollPlaying,
    speedPxPerSec: settings.autoScrollSpeed,
    getContainer: () => viewportRef.current?.getScrollContainer() ?? null,
    onStop: useCallback(() => setAutoScrollPlaying(false), []),
    onReachEnd: useCallback(() => {
      setAutoScrollPlaying(false)
      if (settings.autoNextChapter && nextTarget) {
        pushToast(
          interpolate(t.toasts.switchedChapter, { title: nextTarget.title }),
          'info',
        )
        goNextChapter()
      } else {
        pushToast(t.toasts.autoScrollReachedEnd, 'info')
      }
    }, [
      settings.autoNextChapter,
      nextTarget,
      goNextChapter,
      pushToast,
      t.toasts.switchedChapter,
      t.toasts.autoScrollReachedEnd,
    ]),
  })

  // Zoom Helpers
  const applyZoomDelta = useCallback(
    (delta: number) => {
      setSettings((prev) => {
        const baseZoom = prev.fitMode === 'custom' ? prev.zoom : 100
        const nextZoom = Math.max(25, Math.min(300, Math.round(baseZoom + delta)))
        if (prev.fitMode === 'custom' && prev.zoom === nextZoom) return prev
        const next: ReaderSettings = { ...prev, fitMode: 'custom', zoom: nextZoom }
        scheduleSaveSettings(next)
        return next
      })
    },
    [scheduleSaveSettings],
  )

  const setZoomLevel = useCallback(
    (zoomPercent: number) => {
      const clamped = Math.max(25, Math.min(300, Math.round(zoomPercent)))
      setSettings((prev) => {
        if (prev.fitMode === 'custom' && prev.zoom === clamped) return prev
        const next: ReaderSettings = { ...prev, fitMode: 'custom', zoom: clamped }
        scheduleSaveSettings(next)
        return next
      })
    },
    [scheduleSaveSettings],
  )

  const resetZoom = useCallback(() => {
    updateSettings({ fitMode: 'width', zoom: 100 })
  }, [updateSettings])

  // Dialog Open Actions
  const handleOpenImages = useCallback(async () => {
    if (standaloneBrowser) {
      if (browserFileInputRef.current) {
        browserFileInputRef.current.accept = 'image/*'
        browserFileInputRef.current.click()
      }
      return
    }
    const res = await api.openImageFilesDialog().catch(() => null)
    handleOpenResult(res)
  }, [standaloneBrowser, handleOpenResult])

  const handleOpenArchives = useCallback(async () => {
    if (standaloneBrowser) {
      handleOpenResult(createBrowserDemoResult())
      return
    }
    const res = await api.openArchivesDialog().catch(() => null)
    handleOpenResult(res)
  }, [standaloneBrowser, handleOpenResult])

  const handleOpenPdf = useCallback(async () => {
    if (standaloneBrowser) {
      if (browserFileInputRef.current) {
        browserFileInputRef.current.accept = '.pdf,application/pdf'
        browserFileInputRef.current.click()
      }
      return
    }
    const res = await api.openPdfDialog().catch(() => null)
    handleOpenResult(res)
  }, [standaloneBrowser, handleOpenResult])

  const handleOpenFolder = useCallback(async () => {
    if (standaloneBrowser) {
      handleOpenResult(createBrowserDemoResult())
      return
    }
    if (!platformInfo.canPickFolder) return
    if (isAndroid && api.android.hasLibraryBridge()) {
      setActiveModal('library')
      return
    }
    const res = await api.openFolderDialog().catch(() => null)
    handleOpenResult(res)
  }, [standaloneBrowser, platformInfo.canPickFolder, isAndroid, handleOpenResult])

  const handleOpenImportedPath = useCallback(
    async (path: string, origin?: SafImportOrigin) => {
      if (!path) return
      flushProgress()
      setIsLoadingChapter(true)
      try {
        await closePreviousTempChapters([path])
        if (origin) {
          await api
            .setHistorySourceMeta(
              path,
              origin.treeUri,
              origin.docId,
              origin.name,
              origin.isDir,
            )
            .catch(() => {})
        }
        const res = await api.openPaths([path])
        handleOpenResult(res)
      } catch {
        pushToast(t.toasts.openFailed, 'error')
      } finally {
        setIsLoadingChapter(false)
        setOpenProgress(null)
      }
    },
    [
      closePreviousTempChapters,
      flushProgress,
      handleOpenResult,
      pushToast,
      t.toasts.openFailed,
    ],
  )

  const handleCancelLoading = useCallback(() => {
    intentLoadingRef.current = false
    api.cancelOpen()
    if (isAndroid) {
      api.android.cancelImport()
    }
    setIsLoadingChapter(false)
    setOpenProgress(null)
  }, [isAndroid])

  const handleOpenAny = useCallback(async () => {
    if (standaloneBrowser) {
      if (browserFileInputRef.current) {
        browserFileInputRef.current.accept = 'image/*,.pdf,application/pdf'
        browserFileInputRef.current.click()
      }
      return
    }
    const res = await api.openAnyFilesDialog().catch(() => null)
    handleOpenResult(res)
  }, [standaloneBrowser, handleOpenResult])

  const handleDeleteHistoryEntry = useCallback(
    async (entry: HistoryEntry) => {
      await api.deleteHistoryEntry(entry.path).catch(() => {})
      setHistory((prev) => prev.filter((item) => item.path !== entry.path))
      pushToast(t.toasts.historyEntryRemoved, 'info')
    },
    [pushToast, t.toasts.historyEntryRemoved],
  )

  const reopenAndroidSafEntry = useCallback(
    (entry: HistoryEntry): Promise<string | null> => {
      if (
        !isAndroid ||
        !api.android.hasLibraryBridge() ||
        !entry.safTreeUri ||
        !entry.safDocId
      ) {
        return Promise.resolve(null)
      }
      return new Promise<string | null>((resolve) => {
        const reqId = `reopen-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        let settled = false
        let timer = 0
        let unsubProgress = () => {}
        let unsubDone = () => {}
        let unsubErr = () => {}

        const finish = (resultPath: string | null) => {
          if (settled) return
          settled = true
          unsubProgress()
          unsubDone()
          unsubErr()
          window.clearTimeout(timer)
          resolve(resultPath)
        }

        timer = window.setTimeout(() => finish(null), 90_000)

        unsubProgress = api.android.onImportProgress((progress) => {
          if (progress.requestId !== reqId) return
          setOpenProgress({
            stage: 'archive',
            current: progress.filesCopied,
            total: Math.max(1, progress.totalFiles),
            label: progress.label || entry.safName || entry.title,
          })
        })

        unsubDone = api.android.onLibraryImportDone((payload) => {
          if (payload.requestId !== reqId) return
          if (payload.cancelled || payload.error || !payload.path) {
            finish(null)
            return
          }
          finish(payload.path)
        })

        unsubErr = api.android.onLibraryError(() => {
          finish(null)
        })

        api.android.importLibraryEntry(
          reqId,
          entry.safTreeUri!,
          entry.safDocId!,
          entry.safName || entry.title,
          Boolean(entry.safIsDir),
        )
      })
    },
    [isAndroid],
  )

  const handleOpenHistoryEntry = useCallback(
    async (entry: HistoryEntry) => {
      if (entry.missing && !entry.safTreeUri) {
        pushToast(t.toasts.tempEntryUnavailable, 'info', {
          actionLabel: t.sidebar.deleteEntry,
          durationMs: 4800,
          onAction: () => {
            void handleDeleteHistoryEntry(entry)
          },
        })
        return
      }

      const trySafReimport = async () => {
        if (!entry.safTreeUri || !entry.safDocId) return false
        const origin: SafImportOrigin = {
          treeUri: entry.safTreeUri,
          docId: entry.safDocId,
          name: entry.safName || entry.title,
          isDir: Boolean(entry.safIsDir),
        }
        const reimportedPath = await reopenAndroidSafEntry(entry)
        if (!reimportedPath) {
          pushToast(t.toasts.openFailed, 'error')
          return true
        }
        await handleOpenImportedPath(reimportedPath, origin)
        return true
      }

      flushProgress()
      setIsLoadingChapter(true)
      try {
        if (entry.missing && entry.safTreeUri) {
          await trySafReimport()
          return
        }

        await closePreviousTempChapters([entry.path])
        const res = await api.openPaths([entry.path])
        if ((!res?.active && res?.errors?.length) || !res) {
          if (await trySafReimport()) {
            return
          }
          if (entry.ephemeral || isTempStagedPath(entry.path)) {
            refreshHistory()
            pushToast(t.toasts.tempEntryUnavailable, 'info', {
              actionLabel: t.sidebar.deleteEntry,
              durationMs: 4800,
              onAction: () => {
                void handleDeleteHistoryEntry(entry)
              },
            })
            return
          }
        }
        handleOpenResult(res)
      } catch {
        if (!(await trySafReimport())) {
          pushToast(t.toasts.openFailed, 'error')
        }
      } finally {
        setIsLoadingChapter(false)
        setOpenProgress(null)
      }
    },
    [
      closePreviousTempChapters,
      flushProgress,
      handleDeleteHistoryEntry,
      handleOpenImportedPath,
      handleOpenResult,
      pushToast,
      refreshHistory,
      reopenAndroidSafEntry,
      t.sidebar.deleteEntry,
      t.toasts.openFailed,
      t.toasts.tempEntryUnavailable,
    ],
  )

  // Bookmarks & History Actions
  const isCurrentBookmarked = useMemo(() => {
    if (!activeChapter) return false
    const match = history.find((h) => h.path === activeChapter.chapter.path)
    return Boolean(match?.bookmarked)
  }, [activeChapter, history])

  const toggleCurrentBookmark = useCallback(async () => {
    if (!activeChapter) return
    const ch = activeChapter.chapter
    try {
      const next = await api.toggleBookmark(
        ch.path,
        ch.title,
        ch.sourceType,
        currentPage,
        activeChapter.pages.length,
      )
      refreshHistory()
      pushToast(
        next ? t.toasts.bookmarkAdded : t.toasts.bookmarkRemoved,
        'success',
      )
    } catch {
      // ignore
    }
  }, [
    activeChapter,
    currentPage,
    refreshHistory,
    pushToast,
    t.toasts.bookmarkAdded,
    t.toasts.bookmarkRemoved,
  ])

  const toggleHistoryBookmark = useCallback(
    async (entry: HistoryEntry) => {
      try {
        const next = await api.toggleBookmark(
          entry.path,
          entry.title,
          entry.sourceType,
          entry.lastPage,
          entry.totalPages,
        )
        refreshHistory()
        pushToast(
          next ? t.toasts.bookmarkAdded : t.toasts.bookmarkRemoved,
          'success',
        )
      } catch {
        // ignore
      }
    },
    [refreshHistory, pushToast, t.toasts.bookmarkAdded, t.toasts.bookmarkRemoved],
  )

  const handleClearHistory = useCallback(async () => {
    await api.clearHistory().catch(() => {})
    setHistory([])
    pushToast(t.toasts.historyCleared, 'info')
  }, [pushToast, t.toasts.historyCleared])

  const cycleTheme = useCallback(() => {
    const order: Theme[] = ['dark', 'amoled', 'light']
    const next = order[(order.indexOf(settings.theme) + 1) % order.length]
    updateSettings({ theme: next })
  }, [settings.theme, updateSettings])

  const cycleReaderMode = useCallback(() => {
    setAutoScrollPlaying(false)
    const order: ReaderMode[] = ['webtoon', 'single', 'double']
    const next = order[(order.indexOf(settings.readerMode) + 1) % order.length]
    updateSettings({ readerMode: next })
  }, [settings.readerMode, updateSettings])

  const handleResetAllSettings = useCallback(() => {
    setAutoScrollPlaying(false)
    setCoverOffset(false)
    setSettings((prev) => {
      const next: ReaderSettings = {
        ...DEFAULT_SETTINGS,
        filters: { ...DEFAULT_FILTERS },
        libraryRoots: prev.libraryRoots,
        windowWidth: prev.windowWidth,
        windowHeight: prev.windowHeight,
        windowMaximized: prev.windowMaximized,
      }
      scheduleSaveSettings(next, 0)
      return next
    })
    pushToast(t.toasts.settingsReset, 'success')
  }, [pushToast, scheduleSaveSettings, t.toasts.settingsReset])

  const handleApplyPreset = useCallback(
    (presetName: string, patch: Partial<ReaderSettings>) => {
      setAutoScrollPlaying(false)
      updateSettings(patch)
      pushToast(interpolate(t.toasts.presetApplied, { name: presetName }), 'success')
    },
    [pushToast, t.toasts.presetApplied, updateSettings],
  )

  const handleClearCacheDone = useCallback(
    async (freedLabel: string) => {
      if (isAndroid && activeChapterRef.current) {
        await closeAllChapters()
      }
      refreshHistory()
      if (!isAndroid) {
        void scanLibraryDir(libraryCurrentDirRef.current)
      }
      pushToast(interpolate(t.toasts.cacheCleared, { size: freedLabel }), 'success')
    },
    [
      closeAllChapters,
      isAndroid,
      pushToast,
      refreshHistory,
      scanLibraryDir,
      t.toasts.cacheCleared,
    ],
  )

  const toggleFullscreen = useCallback(async () => {
    if (platformInfo.isMobile) return
    const nextFs = await api.windowToggleFullscreen()
    setIsFullscreen(nextFs)
    if (!nextFs) {
      window.setTimeout(() => {
        void api.windowIsMaximised().then(setIsMaximized).catch(() => {})
      }, 80)
    }
  }, [platformInfo.isMobile])

  const toggleLibraryView = useCallback(() => {
    if (isAndroid && api.android.hasLibraryBridge()) {
      setActiveModal((prev) => (prev === 'library' ? 'none' : 'library'))
      return
    }
    if (isFullscreen) {
      void toggleFullscreen()
    }
    setThumbnailsOpen(false)
    setLibraryOpen((v) => !v)
  }, [isAndroid, isFullscreen, toggleFullscreen])

  const handleOpenLibraryPath = useCallback(
    async (path: string) => {
      if (!path) return
      flushProgress()
      setAutoScrollPlaying(false)
      setLibraryOpen(false)
      setIsLoadingChapter(true)
      try {
        const res = await api.openPaths([path])
        handleOpenResult(res)
      } catch {
        pushToast(t.toasts.openFailed, 'error')
      } finally {
        setIsLoadingChapter(false)
      }
    },
    [flushProgress, handleOpenResult, pushToast, t.toasts.openFailed],
  )

  const handleOpenLibraryItem = useCallback(
    (item: LibraryEntry) => {
      if (item.kind === 'series') {
        setLibraryOpen(true)
        void scanLibraryDir(item.path)
      } else {
        void handleOpenLibraryPath(item.path)
      }
    },
    [handleOpenLibraryPath, scanLibraryDir],
  )

  const toggleSidebarDrawer = useCallback(() => {
    if (isFullscreen) {
      void toggleFullscreen()
    }
    if (isMobileViewport) {
      setMobileSidebarOpen((v) => !v)
    } else {
      updateSettings({ sidebarOpen: !settings.sidebarOpen })
    }
  }, [isFullscreen, isMobileViewport, settings.sidebarOpen, toggleFullscreen, updateSettings])

  // Keyboard Shortcuts
  useKeyboardShortcuts({
    hasChapter: Boolean(activeChapter),
    readerMode: settings.readerMode,
    readingDirection: settings.readingDirection,
    activeModal,
    settingsOpen,
    thumbnailsOpen,
    isFullscreen,
    onNextPage: handleNextPage,
    onPrevPage: handlePrevPage,
    onScrollStep: (deltaY) => viewportRef.current?.scrollStep(deltaY),
    onNextChapter: goNextChapter,
    onPrevChapter: goPrevChapter,
    onToggleAutoScroll: () => setAutoScrollPlaying((p) => !p),
    onZoomIn: () => applyZoomDelta(15),
    onZoomOut: () => applyZoomDelta(-15),
    onZoomReset: resetZoom,
    onSetReaderMode: (mode: ReaderMode) => {
      setAutoScrollPlaying(false)
      updateSettings({ readerMode: mode })
    },
    onToggleBookmark: () => void toggleCurrentBookmark(),
    onToggleSidebar: toggleSidebarDrawer,
    onToggleLibrary: toggleLibraryView,
    onToggleThumbnails: () => setThumbnailsOpen((v) => !v),
    onToggleSettings: () => setSettingsOpen((v) => !v),
    onToggleFullscreen: () => void toggleFullscreen(),
    onOpenShortcuts: () => setActiveModal('shortcuts'),
    onOpenFiles: () => void handleOpenAny(),
    onOpenFolder: () => void handleOpenFolder(),
    onEscape: () => {
      if (activeModal !== 'none') {
        setActiveModal('none')
      } else if (settingsOpen) {
        setSettingsOpen(false)
      } else if (thumbnailsOpen) {
        setThumbnailsOpen(false)
      } else if (isMobileViewport && mobileSidebarOpen) {
        setMobileSidebarOpen(false)
      } else if (isFullscreen) {
        void toggleFullscreen()
      } else if (libraryOpen) {
        setLibraryOpen(false)
      } else if (activeChapter) {
        void closeChapter(activeChapter.chapter.id)
      }
    },
  })

  androidBackHandlerRef.current = () => {
    if (activeModal !== 'none') {
      setActiveModal('none')
      return
    }
    if (settingsOpen) {
      setSettingsOpen(false)
      return
    }
    if (thumbnailsOpen) {
      setThumbnailsOpen(false)
      return
    }
    if (isMobileViewport && mobileSidebarOpen) {
      setMobileSidebarOpen(false)
      return
    }
    if (libraryOpen) {
      setLibraryOpen(false)
      return
    }
    if (activeChapter) {
      const leaving = activeChapter
      const wasFinished = hasFinishedChapter(
        leaving,
        currentPage,
        lastScrollRatioRef.current,
        settings.readerMode,
      )
      flushProgress()
      setAutoScrollPlaying(false)
      setMobileHudHidden(false)
      setActiveChapter(null)
      void api.clearCache().catch(() => {})
      if (wasFinished && isTempStagedPath(leaving.chapter.path)) {
        cancelPendingCloseTimer(leaving.chapter.id)
        void api
          .closeChapter(leaving.chapter.id)
          .then(() => {
            setChapters((prev) => prev.filter((c) => c.id !== leaving.chapter.id))
          })
          .catch(() => {})
      }
      lastAndroidBackAtRef.current = performance.now()
      pushToast(t.toasts.returnedToLibrary, 'info')
      return
    }
    const now = performance.now()
    if (now - lastAndroidBackAtRef.current < 2000) {
      clearAllPendingCloseTimers()
      flushProgress()
      void api
        .closeAllChapters()
        .catch(() => {})
        .finally(() => {
          setChapters([])
          setActiveChapter(null)
          setCurrentPage(0)
          api.android.clearTempCache()
          api.android.finishApp()
        })
    } else {
      lastAndroidBackAtRef.current = now
      pushToast(t.toasts.pressBackAgainToExit, 'info')
    }
  }

  volumeKeyHandlerRef.current = (dir) => {
    if (!activeChapter || activeModal !== 'none' || settingsOpen || thumbnailsOpen) {
      return
    }
    if (settings.readerMode === 'webtoon') {
      const step = Math.max(240, Math.round(window.innerHeight * 0.65))
      viewportRef.current?.scrollStep(dir === 'down' ? step : -step)
    } else if (dir === 'down') {
      handleNextPage()
    } else {
      handlePrevPage()
    }
  }

  const activePageLabel =
    activeChapter && activeChapter.pages.length > 0
      ? `${currentPage + 1} / ${activeChapter.pages.length}`
      : undefined

  return (
    <div
      data-file-drop-target="true"
      className="wails-drop-zone relative flex h-full h-[var(--koma-vh)] w-full flex-col overflow-hidden bg-[var(--bg-surface)] text-[var(--text-primary)]"
    >
      {/* Browser Standalone Hidden File Picker */}
      {standaloneBrowser && (
        <input
          ref={browserFileInputRef}
          type="file"
          multiple
          accept="image/*,.pdf,application/pdf"
          className="hidden"
          onChange={(e) => {
            const files = e.target.files ? Array.from(e.target.files) : []
            if (files.length > 0) {
              handleOpenResult(createBrowserFilesResult(files))
            }
            e.target.value = ''
          }}
        />
      )}

      {/* Custom Frameless Title Bar */}
      <TitleBar
        t={t}
        language={settings.language}
        theme={settings.theme}
        version={appInfo.version}
        isMobile={platformInfo.isMobile}
        isAndroid={isAndroid}
        isMobileViewport={isMobileViewport}
        canPickFolder={platformInfo.canPickFolder}
        hasActiveChapter={Boolean(activeChapter) && !libraryOpen}
        libraryOpen={libraryOpen && !isAndroid}
        mobileHudHidden={mobileHudHidden}
        isMaximized={isMaximized}
        isFullscreen={isFullscreen}
        zenVisible={zenVisible}
        sidebarOpen={effectiveSidebarOpen}
        activeChapterTitle={libraryOpen && !isAndroid ? t.library.title : activeChapter?.chapter.title}
        pageLabel={libraryOpen && !isAndroid ? undefined : activePageLabel}
        onToggleSidebar={toggleSidebarDrawer}
        onToggleLibrary={toggleLibraryView}
        onOpenImages={() => void handleOpenImages()}
        onOpenArchives={() => void handleOpenArchives()}
        onOpenPdf={() => void handleOpenPdf()}
        onOpenFolder={() => void handleOpenFolder()}
        onOpenAny={() => void handleOpenAny()}
        onCycleTheme={cycleTheme}
        onSelectTheme={(theme) => updateSettings({ theme })}
        onToggleLanguage={() =>
          updateSettings({ language: settings.language === 'en' ? 'fa' : 'en' })
        }
        onToggleSettings={() => setSettingsOpen((v) => !v)}
        onToggleFullscreen={() => void toggleFullscreen()}
        onOpenShortcuts={() => setActiveModal('shortcuts')}
        onOpenAbout={() => setActiveModal('about')}
        onMinimize={() => api.windowMinimise()}
        onToggleMaximize={() => {
          api.windowToggleMaximise()
          window.setTimeout(() => {
            void api.windowIsMaximised().then(setIsMaximized).catch(() => {})
          }, 80)
        }}
        onClose={() => {
          flushProgress()
          api.windowClose()
        }}
      />

      {/* Main Workspace (inset 6px on desktop normal state so edge resize isn't blocked by RTL/LTR scrollbars) */}
      <div
        {...sidebarSwipe}
        className={`relative flex min-h-0 flex-1 overflow-hidden ${
          !platformInfo.isMobile && !isMaximized && !isFullscreen
            ? 'bg-[var(--bg-surface)] px-[6px] pb-[6px]'
            : ''
        }`}
      >
        <SidebarDrawer
          t={t}
          language={settings.language}
          isOpen={effectiveSidebarOpen}
          isMobileViewport={isMobileViewport}
          isAndroid={isAndroid}
          canPickFolder={platformInfo.canPickFolder}
          activeTab={sidebarTab}
          onTabChange={setSidebarTab}
          chapters={chapters}
          activeChapter={activeChapter}
          history={history}
          libraryRoots={settings.libraryRoots}
          libraryCurrentDir={libraryCurrentDir}
          libraryEntries={libraryScan.entries}
          libraryLoading={libraryLoading}
          autoDiscoverSiblings={settings.autoDiscoverSiblings}
          onSelectChapter={(id) => {
            if (isMobileViewport) setMobileSidebarOpen(false)
            void selectChapter(id)
          }}
          onCloseChapter={(id) => void closeChapter(id)}
          onCloseOtherChapters={(id) => void closeOtherChapters(id)}
          onCloseAllChapters={() => void closeAllChapters()}
          onOpenSibling={(path) => {
            if (isMobileViewport) setMobileSidebarOpen(false)
            void openSibling(path)
          }}
          onPrevChapter={goPrevChapter}
          onNextChapter={goNextChapter}
          canPrevChapter={Boolean(prevTarget)}
          canNextChapter={Boolean(nextTarget)}
          onOpenHistoryEntry={(entry) => {
            if (isMobileViewport) setMobileSidebarOpen(false)
            void handleOpenHistoryEntry(entry)
          }}
          onToggleHistoryBookmark={(entry) => void toggleHistoryBookmark(entry)}
          onDeleteHistoryEntry={(entry) => void handleDeleteHistoryEntry(entry)}
          onClearHistory={() => void handleClearHistory()}
          onAddLibraryRoot={() => void handleAddLibraryRoot()}
          onOpenLibraryFull={() => {
            if (isMobileViewport) setMobileSidebarOpen(false)
            if (isAndroid && api.android.hasLibraryBridge()) {
              setActiveModal('library')
            } else {
              setLibraryOpen(true)
            }
          }}
          onNavigateLibraryDir={(dirPath) => void scanLibraryDir(dirPath)}
          onOpenLibraryPath={(path) => {
            if (isMobileViewport) setMobileSidebarOpen(false)
            void handleOpenLibraryPath(path)
          }}
          onPdfCoverSaved={handlePdfCoverSaved}
          onCloseDrawer={() => setMobileSidebarOpen(false)}
        />

        {/* Active Reader / Library / Welcome Workspace Pane */}
        <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {libraryOpen && !isAndroid ? (
            <LibraryView
              t={t}
              language={settings.language}
              roots={settings.libraryRoots}
              currentDir={libraryCurrentDir}
              entries={libraryScan.entries}
              loading={libraryLoading}
              errors={libraryScan.errors}
              hasActiveChapter={Boolean(activeChapter)}
              onAddRoot={() => void handleAddLibraryRoot()}
              onRemoveRoot={(root) => void handleRemoveLibraryRoot(root)}
              onNavigateDir={(dir) => void scanLibraryDir(dir)}
              onRefresh={() => void scanLibraryDir(libraryCurrentDirRef.current)}
              onOpenPath={(path) => void handleOpenLibraryPath(path)}
              onPdfCoverSaved={handlePdfCoverSaved}
              onBack={() => setLibraryOpen(false)}
            />
          ) : activeChapter ? (
            <ReaderViewport
            ref={viewportRef}
            t={t}
            chapterContent={activeChapter}
            settings={settings}
            currentPage={currentPage}
            coverOffset={coverOffset}
            isLoadingChapter={isLoadingChapter || isProbingPdf}
            isMobileViewport={isMobileViewport}
            hasOverlayHeader={isFullscreen || (platformInfo.isMobile && isMobileViewport)}
            isAndroid={isAndroid}
            batteryInfo={batteryInfo}
            immersiveStatusVisible={Boolean(
              isAndroid &&
                settings.showStatusOverlay &&
                (isFullscreen || mobileHudHidden),
            )}
            canPrevChapter={Boolean(prevTarget)}
            canNextChapter={Boolean(nextTarget)}
            onPageChange={handlePageChange}
            onZoomDelta={applyZoomDelta}
            onZoomSet={setZoomLevel}
            onZoomReset={resetZoom}
            onPrevChapter={goPrevChapter}
            onNextChapter={goNextChapter}
            onMiddleClickArea={() => {
              if (isFullscreen) {
                setZenVisible((v) => !v)
              } else if (isMobileViewport) {
                setMobileHudHidden((v) => !v)
              }
            }}
          />
        ) : isLoadingChapter ? (
          <div className="mr-fade-in relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-[var(--bg-canvas)] px-6 text-center text-[var(--text-secondary)]">
            <div
              aria-hidden="true"
              className="mr-ambient-aura pointer-events-none absolute inset-0"
            />
            <div className="glass-panel relative z-10 flex w-full max-w-xs flex-col items-center gap-4 rounded-2xl border border-[var(--glass-border)] p-6">
              <Loader2 className="h-8 w-8 animate-spin text-[var(--accent-primary)]" />
              <div className="w-full space-y-2">
                <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                  {openProgress && openProgress.total > 0 && openProgress.label
                    ? interpolate(t.reader.openingStage, {
                        label: openProgress.label,
                        current: Math.min(openProgress.total, openProgress.current + 1),
                        total: openProgress.total,
                      })
                    : t.reader.loadingChapter}
                </p>
                {openProgress && openProgress.total > 0 && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-hover)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-150"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(8, Math.round(((openProgress.current + 1) / openProgress.total) * 100)),
                        )}%`,
                      }}
                    />
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={handleCancelLoading}
                className="ui-transition rounded-xl border border-[var(--glass-border)] bg-[var(--bg-subtle)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-95"
              >
                {t.reader.cancelLoading}
              </button>
            </div>
          </div>
        ) : (
          <WelcomeScreen
            t={t}
            history={history}
            libraryRoots={settings.libraryRoots}
            libraryPreview={libraryScan.entries}
            isStandaloneBrowser={standaloneBrowser}
            isMobile={platformInfo.isMobile}
            isAndroid={isAndroid}
            canPickFolder={platformInfo.canPickFolder}
            onOpenImages={() => void handleOpenImages()}
            onOpenArchives={() => void handleOpenArchives()}
            onOpenPdf={() => void handleOpenPdf()}
            onOpenFolder={() => void handleOpenFolder()}
            onOpenLibrary={() => {
              setLibraryOpen(true)
              void scanLibraryDir('')
            }}
            onAddLibraryRoot={() => void handleAddLibraryRoot()}
            onOpenLibraryItem={handleOpenLibraryItem}
            onPdfCoverSaved={handlePdfCoverSaved}
            onOpenDemo={() => handleOpenResult(createBrowserDemoResult())}
            onOpenHistoryEntry={(entry) => void handleOpenHistoryEntry(entry)}
            onOpenHistoryTab={() => {
              setSidebarTab('history')
              if (isMobileViewport) {
                setMobileSidebarOpen(true)
              } else {
                updateSettings({ sidebarOpen: true })
              }
            }}
            onOpenShortcuts={() => setActiveModal('shortcuts')}
            onOpenDonate={() => setActiveModal('about')}
          />
        )}

          {/* Floating Reader HUD & Thumbnail Filmstrip scoped to reader pane */}
          {!libraryOpen && activeChapter && activeChapter.pages.length > 0 && (
            <>
              <ThumbnailDrawer
                t={t}
                isOpen={thumbnailsOpen}
                chapterId={activeChapter.chapter.id}
                sizeBytes={activeChapter.chapter.sizeBytes}
                isPdf={activeChapter.chapter.sourceType === 'pdf'}
                pages={activeChapter.pages}
                currentPage={currentPage}
                onSelectPage={(idx) => {
                  jumpToPage(idx)
                  setThumbnailsOpen(false)
                }}
                onClose={() => setThumbnailsOpen(false)}
              />

              <FloatingHud
                t={t}
                language={settings.language}
                isMobile={platformInfo.isMobile}
                isFullscreen={isFullscreen}
                zenVisible={zenVisible}
                isMobileViewport={isMobileViewport}
                mobileHudHidden={mobileHudHidden}
                currentPage={currentPage}
                totalPages={activeChapter.pages.length}
                chapterId={activeChapter.chapter.id}
                sizeBytes={activeChapter.chapter.sizeBytes}
                isPdf={activeChapter.chapter.sourceType === 'pdf'}
                pages={activeChapter.pages}
                isBookmarked={isCurrentBookmarked}
                readerMode={settings.readerMode}
                readingDirection={settings.readingDirection}
                fitMode={settings.fitMode}
                zoom={settings.zoom}
                autoScrollPlaying={autoScrollPlaying}
                autoScrollSpeed={settings.autoScrollSpeed}
                thumbnailsOpen={thumbnailsOpen}
                canPrevChapter={Boolean(prevTarget)}
                canNextChapter={Boolean(nextTarget)}
                onSelectPage={jumpToPage}
                onPrevPage={handlePrevPage}
                onNextPage={handleNextPage}
                onPrevChapter={goPrevChapter}
                onNextChapter={goNextChapter}
                onToggleBookmark={() => void toggleCurrentBookmark()}
                onZoomIn={() => applyZoomDelta(15)}
                onZoomOut={() => applyZoomDelta(-15)}
                onZoomReset={resetZoom}
                onToggleAutoScroll={() => setAutoScrollPlaying((p) => !p)}
                onChangeAutoScrollSpeed={(speed) =>
                  updateSettings({ autoScrollSpeed: speed })
                }
                onToggleThumbnails={() => setThumbnailsOpen((v) => !v)}
                onCycleReaderMode={cycleReaderMode}
                onToggleDirection={() =>
                  updateSettings({
                    readingDirection:
                      settings.readingDirection === 'rtl' ? 'ltr' : 'rtl',
                  })
                }
              />
            </>
          )}

          {/* Zen Mode Entry Banner */}
          {isFullscreen && zenBannerVisible && (
            <div className="pointer-events-none absolute top-14 left-1/2 z-40 -translate-x-1/2">
              <div className="mr-fade-up glass-panel rounded-full border border-[var(--border-strong)] px-4 py-1.5 text-xs font-medium text-[var(--text-secondary)]">
                {t.hud.zenHint}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Settings Drawer */}
      <SettingsDrawer
        t={t}
        isOpen={settingsOpen}
        isAndroid={isAndroid}
        settings={settings}
        coverOffset={coverOffset}
        onToggleCoverOffset={() => setCoverOffset((v) => !v)}
        onUpdateSettings={updateSettings}
        onApplyPreset={handleApplyPreset}
        onUpdateFilters={updateFilters}
        onClearCacheDone={(sizeLabel) => void handleClearCacheDone(sizeLabel)}
        onResetAllSettings={handleResetAllSettings}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Modals */}
      <AndroidLibraryModal
        t={t}
        language={settings.language}
        isOpen={activeModal === 'library'}
        history={history}
        onOpenImportedPath={(path, origin) =>
          void handleOpenImportedPath(path, origin)
        }
        onError={(msg) => pushToast(msg, 'error')}
        onClose={() => setActiveModal('none')}
      />

      <AboutModal
        t={t}
        isOpen={activeModal === 'about'}
        canOpenDataFolder={platformInfo.canOpenDataFolder}
        appInfo={appInfo}
        onOpenExternal={(url) => api.openExternalURL(url)}
        onOpenDataFolder={() => void api.openDataFolder()}
        onCopySuccess={(msg) => pushToast(msg, 'success')}
        onClose={() => setActiveModal('none')}
      />

      <ShortcutsModal
        t={t}
        isOpen={activeModal === 'shortcuts'}
        onClose={() => setActiveModal('none')}
      />

      {/* Drag & Drop Overlay & Toasts */}
      <DragDropOverlay visible={isDraggingFiles} t={t} />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}

export default App
