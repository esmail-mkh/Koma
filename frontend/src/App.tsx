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
  BackupImportResult,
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
  ReadingStatus,
  SeriesProfile,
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
  const [activeSeriesProfile, setActiveSeriesProfile] = useState<SeriesProfile | null>(null)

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
  const profileSaveTimerRef = useRef<number | null>(null)
  const pendingProfileRef = useRef<SeriesProfile | null>(null)
  const settingsRef = useRef<ReaderSettings>(settings)
  settingsRef.current = settings
  const activeSeriesProfileRef = useRef<SeriesProfile | null>(null)
  activeSeriesProfileRef.current = activeSeriesProfile
  const progressTimerRef = useRef<number | null>(null)
  const zenTimerRef = useRef<number | null>(null)
  const pendingCloseTimersRef = useRef<Map<string, number>>(new Map())
  const lastAndroidBackAtRef = useRef<number>(0)
  const lastDesktopEscAtRef = useRef<number>(0)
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

  const effectiveSettings = useMemo<ReaderSettings>(() => {
    if (!activeChapter || !settings.perSeriesProfiles || !activeSeriesProfile) {
      return settings
    }
    return {
      ...settings,
      readerMode: activeSeriesProfile.readerMode,
      readingDirection: activeSeriesProfile.readingDirection,
      fitMode: activeSeriesProfile.fitMode,
      zoom: activeSeriesProfile.zoom,
      pageGap: activeSeriesProfile.pageGap,
      maxContentWidth: activeSeriesProfile.maxContentWidth,
      autoScrollSpeed: activeSeriesProfile.autoScrollSpeed,
      filters: activeSeriesProfile.filters,
    }
  }, [activeChapter, settings, activeSeriesProfile])
  const effectiveSettingsRef = useRef<ReaderSettings>(effectiveSettings)
  effectiveSettingsRef.current = effectiveSettings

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

  const flushSeriesProfile = useCallback(() => {
    if (profileSaveTimerRef.current !== null) {
      window.clearTimeout(profileSaveTimerRef.current)
      profileSaveTimerRef.current = null
    }
    const pending = pendingProfileRef.current
    if (!pending) return
    pendingProfileRef.current = null
    void api.saveSeriesProfile(pending).catch(() => {})
  }, [])

  const scheduleSaveSeriesProfile = useCallback((profile: SeriesProfile, delayMs = 220) => {
    pendingProfileRef.current = profile
    if (profileSaveTimerRef.current !== null) {
      window.clearTimeout(profileSaveTimerRef.current)
    }
    profileSaveTimerRef.current = window.setTimeout(() => {
      profileSaveTimerRef.current = null
      const pending = pendingProfileRef.current
      if (!pending) return
      pendingProfileRef.current = null
      void api.saveSeriesProfile(pending).catch(() => {})
    }, delayMs)
  }, [])

  const applyActivatedChapter = useCallback((content: ChapterContent) => {
    const prevSeriesKey = activeChapterRef.current?.chapter.seriesKey || ''
    const nextSeriesKey = content.chapter.seriesKey || ''
    setActiveChapter(content)
    if (settingsRef.current.perSeriesProfiles && content.seriesProfile) {
      setActiveSeriesProfile(content.seriesProfile)
      setCoverOffset(Boolean(content.seriesProfile.coverOffset))
    } else {
      setActiveSeriesProfile(null)
      if (!nextSeriesKey || prevSeriesKey !== nextSeriesKey) {
        setCoverOffset(false)
      }
    }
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
        flushSeriesProfile()
        setAutoScrollPlaying(false)
        applyActivatedChapter(res.active)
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
              applyActivatedChapter(content)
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
    [applyActivatedChapter, cancelPendingCloseTimer, flushProgress, flushSeriesProfile, pushToast, refreshHistory],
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
      flushSeriesProfile()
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
  }, [clearAllPendingCloseTimers, flushProgress, flushSeriesProfile, refreshHistory])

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

  const buildProfileSnapshot = useCallback(
    (
      seriesKey: string,
      seriesTitle: string | undefined,
      base: ReaderSettings,
      patch: Partial<ReaderSettings>,
      nextCoverOffset: boolean,
    ): SeriesProfile => ({
      key: seriesKey,
      title: seriesTitle || undefined,
      readerMode: patch.readerMode ?? base.readerMode,
      readingDirection: patch.readingDirection ?? base.readingDirection,
      fitMode: patch.fitMode ?? base.fitMode,
      zoom: patch.zoom ?? base.zoom,
      pageGap: patch.pageGap ?? base.pageGap,
      maxContentWidth: patch.maxContentWidth ?? base.maxContentWidth,
      autoScrollSpeed: patch.autoScrollSpeed ?? base.autoScrollSpeed,
      coverOffset: nextCoverOffset,
      filters: patch.filters ?? base.filters,
      updatedAt: new Date().toISOString(),
    }),
    [],
  )

  const updateSettings = useCallback(
    (patch: Partial<ReaderSettings>) => {
      const seriesKey = activeChapterRef.current?.chapter.seriesKey || ''
      const seriesTitle =
        activeChapterRef.current?.chapter.seriesTitle ||
        activeChapterRef.current?.chapter.title
      const perSeriesActive = Boolean(
        seriesKey &&
          settingsRef.current.perSeriesProfiles &&
          patch.perSeriesProfiles !== false,
      )

      const seriesPatch: Partial<ReaderSettings> = {}
      const globalPatch: Partial<ReaderSettings> = {}

      if (patch.readerMode !== undefined) seriesPatch.readerMode = patch.readerMode
      if (patch.readingDirection !== undefined) {
        seriesPatch.readingDirection = patch.readingDirection
      }
      if (patch.fitMode !== undefined) seriesPatch.fitMode = patch.fitMode
      if (patch.zoom !== undefined) seriesPatch.zoom = patch.zoom
      if (patch.pageGap !== undefined) seriesPatch.pageGap = patch.pageGap
      if (patch.maxContentWidth !== undefined) {
        seriesPatch.maxContentWidth = patch.maxContentWidth
      }
      if (patch.autoScrollSpeed !== undefined) {
        seriesPatch.autoScrollSpeed = patch.autoScrollSpeed
      }
      if (patch.filters !== undefined) seriesPatch.filters = patch.filters

      if (patch.language !== undefined) globalPatch.language = patch.language
      if (patch.theme !== undefined) globalPatch.theme = patch.theme
      if (patch.autoDiscoverSiblings !== undefined) {
        globalPatch.autoDiscoverSiblings = patch.autoDiscoverSiblings
      }
      if (patch.autoNextChapter !== undefined) {
        globalPatch.autoNextChapter = patch.autoNextChapter
      }
      if (patch.perSeriesProfiles !== undefined) {
        globalPatch.perSeriesProfiles = patch.perSeriesProfiles
      }
      if (patch.showPageNumbers !== undefined) {
        globalPatch.showPageNumbers = patch.showPageNumbers
      }
      if (patch.keepScreenOn !== undefined) {
        globalPatch.keepScreenOn = patch.keepScreenOn
      }
      if (patch.volumeKeyPaging !== undefined) {
        globalPatch.volumeKeyPaging = patch.volumeKeyPaging
      }
      if (patch.immersiveMode !== undefined) {
        globalPatch.immersiveMode = patch.immersiveMode
      }
      if (patch.showStatusOverlay !== undefined) {
        globalPatch.showStatusOverlay = patch.showStatusOverlay
      }
      if (patch.orientationLock !== undefined) {
        globalPatch.orientationLock = patch.orientationLock
      }
      if (patch.glassmorphism !== undefined) {
        globalPatch.glassmorphism = patch.glassmorphism
      }
      if (patch.sidebarOpen !== undefined) globalPatch.sidebarOpen = patch.sidebarOpen
      if (patch.libraryRoots !== undefined) {
        globalPatch.libraryRoots = patch.libraryRoots
      }
      if (patch.windowWidth !== undefined) globalPatch.windowWidth = patch.windowWidth
      if (patch.windowHeight !== undefined) globalPatch.windowHeight = patch.windowHeight
      if (patch.windowMaximized !== undefined) {
        globalPatch.windowMaximized = patch.windowMaximized
      }

      const hasSeriesPatch = Object.keys(seriesPatch).length > 0
      if (perSeriesActive && hasSeriesPatch) {
        const base = effectiveSettingsRef.current
        const nextProfile = buildProfileSnapshot(
          seriesKey,
          seriesTitle,
          base,
          seriesPatch,
          activeSeriesProfileRef.current?.coverOffset ?? coverOffset,
        )
        setActiveSeriesProfile(nextProfile)
        scheduleSaveSeriesProfile(nextProfile)
      } else if (hasSeriesPatch) {
        Object.assign(globalPatch, seriesPatch)
      }

      if (patch.perSeriesProfiles === true && seriesKey) {
        void api.getSeriesProfile(seriesKey).then((loaded) => {
          if (activeChapterRef.current?.chapter.seriesKey === seriesKey) {
            setActiveSeriesProfile(loaded)
            setCoverOffset(Boolean(loaded?.coverOffset))
          }
        })
      } else if (patch.perSeriesProfiles === false) {
        flushSeriesProfile()
      }

      if (Object.keys(globalPatch).length > 0) {
        setSettings((prev) => {
          const next: ReaderSettings = { ...prev, ...globalPatch }
          scheduleSaveSettings(next)
          return next
        })
      }
    },
    [
      buildProfileSnapshot,
      coverOffset,
      flushSeriesProfile,
      scheduleSaveSeriesProfile,
      scheduleSaveSettings,
    ],
  )

  const updateFilters = useCallback(
    (patch: Partial<ImageFilters>) => {
      const seriesKey = activeChapterRef.current?.chapter.seriesKey || ''
      const seriesTitle =
        activeChapterRef.current?.chapter.seriesTitle ||
        activeChapterRef.current?.chapter.title
      if (seriesKey && settingsRef.current.perSeriesProfiles) {
        const base = effectiveSettingsRef.current
        const nextFilters: ImageFilters = { ...base.filters, ...patch }
        const nextProfile = buildProfileSnapshot(
          seriesKey,
          seriesTitle,
          base,
          { filters: nextFilters },
          activeSeriesProfileRef.current?.coverOffset ?? coverOffset,
        )
        setActiveSeriesProfile(nextProfile)
        scheduleSaveSeriesProfile(nextProfile, 180)
        return
      }
      setSettings((prev) => {
        const next: ReaderSettings = {
          ...prev,
          filters: { ...prev.filters, ...patch },
        }
        scheduleSaveSettings(next, 180)
        return next
      })
    },
    [buildProfileSnapshot, coverOffset, scheduleSaveSeriesProfile, scheduleSaveSettings],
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
      effectiveSettings.maxContentWidth > 0 && effectiveSettings.maxContentWidth < 1800
        ? Math.min(avail, effectiveSettings.maxContentWidth)
        : avail
    const scale = effectiveSettings.fitMode === 'custom' ? effectiveSettings.zoom / 100 : 1
    return Math.round(colW * scale * dpr)
  }, [
    activeChapter?.chapter.sourceType,
    effectiveSettings.maxContentWidth,
    effectiveSettings.fitMode,
    effectiveSettings.zoom,
  ])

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
        !hasFinishedChapter(prev, pageIdx, scrollRatio, effectiveSettings.readerMode)
      ) {
        return
      }
      await api.closeChapter(prev.chapter.id).catch(() => {})
      setChapters((list) => list.filter((c) => c.id !== prev.chapter.id))
    },
    [effectiveSettings.readerMode],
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
      flushSeriesProfile()
      setAutoScrollPlaying(false)
      setIsLoadingChapter(true)
      try {
        const content = await api.activateChapter(chapterId)
        if (content) {
          applyActivatedChapter(content)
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
      applyActivatedChapter,
      cancelPendingCloseTimer,
      closeFinishedTempChapter,
      flushProgress,
      flushSeriesProfile,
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
      flushSeriesProfile()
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
    [closeFinishedTempChapter, flushProgress, flushSeriesProfile, handleOpenResult, pushToast, t.toasts.openFailed],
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
        flushSeriesProfile()
        setAutoScrollPlaying(false)
      }

      setChapters(remaining)
      if (wasActive) {
        if (remaining.length === 0) {
          setThumbnailsOpen(false)
          setActiveChapter(null)
          setActiveSeriesProfile(null)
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
    flushSeriesProfile()
    setAutoScrollPlaying(false)
    await api.closeAllChapters().catch(() => {})
    setThumbnailsOpen(false)
    setChapters([])
    setActiveChapter(null)
    setActiveSeriesProfile(null)
    setCurrentPage(0)
  }, [clearAllPendingCloseTimers, flushProgress, flushSeriesProfile])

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
      if (effectiveSettings.readerMode === 'webtoon') {
        viewportRef.current?.scrollToPage(clamped, 'smooth')
      }
    },
    [activeChapter, handlePageChange, effectiveSettings.readerMode],
  )

  const handleNextPage = useCallback(() => {
    if (!activeChapter) return
    if (effectiveSettings.readerMode === 'double' && viewportRef.current) {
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
    effectiveSettings.readerMode,
    currentPage,
    jumpToPage,
    nextTarget,
    goNextChapter,
  ])

  const handlePrevPage = useCallback(() => {
    if (!activeChapter) return
    if (effectiveSettings.readerMode === 'double' && viewportRef.current) {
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
    effectiveSettings.readerMode,
    currentPage,
    jumpToPage,
    prevTarget,
    goPrevChapter,
  ])

  // Auto-Scroll hook
  useAutoScroll({
    enabled: Boolean(activeChapter && effectiveSettings.readerMode === 'webtoon'),
    isPlaying: autoScrollPlaying,
    speedPxPerSec: effectiveSettings.autoScrollSpeed,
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
      const cur = effectiveSettingsRef.current
      const baseZoom = cur.fitMode === 'custom' ? cur.zoom : 100
      const nextZoom = Math.max(25, Math.min(300, Math.round(baseZoom + delta)))
      if (cur.fitMode === 'custom' && cur.zoom === nextZoom) return
      updateSettings({ fitMode: 'custom', zoom: nextZoom })
    },
    [updateSettings],
  )

  const setZoomLevel = useCallback(
    (zoomPercent: number) => {
      const cur = effectiveSettingsRef.current
      const clamped = Math.max(25, Math.min(300, Math.round(zoomPercent)))
      if (cur.fitMode === 'custom' && cur.zoom === clamped) return
      updateSettings({ fitMode: 'custom', zoom: clamped })
    },
    [updateSettings],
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

  const handleChangeReadingStatus = useCallback(
    async (
      path: string,
      title: string,
      sourceType: string,
      status: ReadingStatus,
    ) => {
      if (!path) return
      try {
        const normalized = await api.setReadingStatus(path, title, sourceType, status)
        const nextStatus: ReadingStatus = normalized || 'unread'
        setChapters((prev) =>
          prev.map((ch) =>
            ch.path === path
              ? {
                  ...ch,
                  readingStatus: nextStatus,
                  lastPage: nextStatus === 'unread' ? 0 : ch.lastPage,
                }
              : ch,
          ),
        )
        setActiveChapter((prev) => {
          if (!prev) return prev
          const updatedChapter =
            prev.chapter.path === path
              ? {
                  ...prev.chapter,
                  readingStatus: nextStatus,
                  lastPage: nextStatus === 'unread' ? 0 : prev.chapter.lastPage,
                }
              : prev.chapter
          const updatedSiblings = prev.siblings.map((sib) =>
            sib.path === path
              ? {
                  ...sib,
                  readingStatus: nextStatus,
                  completed: nextStatus === 'completed',
                  lastPage: nextStatus === 'unread' ? 0 : sib.lastPage,
                }
              : sib,
          )
          return {
            ...prev,
            chapter: updatedChapter,
            siblings: updatedSiblings,
          }
        })
        refreshHistory()
        if (!isAndroid && libraryCurrentDirRef.current) {
          void scanLibraryDir(libraryCurrentDirRef.current)
        }
        pushToast(
          interpolate(t.toasts.statusUpdated, { status: t.status[nextStatus] }),
          'success',
        )
      } catch {
        // ignore
      }
    },
    [isAndroid, pushToast, refreshHistory, scanLibraryDir, t.status, t.toasts.statusUpdated],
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
    const next = order[(order.indexOf(effectiveSettings.readerMode) + 1) % order.length]
    updateSettings({ readerMode: next })
  }, [effectiveSettings.readerMode, updateSettings])

  const handleToggleCoverOffset = useCallback(() => {
    const nextOffset = !coverOffset
    setCoverOffset(nextOffset)
    const seriesKey = activeChapterRef.current?.chapter.seriesKey || ''
    if (seriesKey && settingsRef.current.perSeriesProfiles) {
      const seriesTitle =
        activeChapterRef.current?.chapter.seriesTitle ||
        activeChapterRef.current?.chapter.title
      const nextProfile = buildProfileSnapshot(
        seriesKey,
        seriesTitle,
        effectiveSettingsRef.current,
        {},
        nextOffset,
      )
      setActiveSeriesProfile(nextProfile)
      scheduleSaveSeriesProfile(nextProfile)
    }
  }, [buildProfileSnapshot, coverOffset, scheduleSaveSeriesProfile])

  const handleResetSeriesProfile = useCallback(async () => {
    const seriesKey = activeChapterRef.current?.chapter.seriesKey || ''
    if (!seriesKey) return
    if (profileSaveTimerRef.current !== null) {
      window.clearTimeout(profileSaveTimerRef.current)
      profileSaveTimerRef.current = null
    }
    pendingProfileRef.current = null
    await api.deleteSeriesProfile(seriesKey).catch(() => {})
    setActiveSeriesProfile(null)
    setCoverOffset(false)
    pushToast(t.toasts.seriesProfileReset, 'info')
  }, [pushToast, t.toasts.seriesProfileReset])

  const handleBackupImported = useCallback(
    async (res: BackupImportResult) => {
      if (profileSaveTimerRef.current !== null) {
        window.clearTimeout(profileSaveTimerRef.current)
        profileSaveTimerRef.current = null
      }
      pendingProfileRef.current = null
      setSettings(res.settings)
      refreshHistory()
      if (!isAndroid) {
        void scanLibraryDir(libraryCurrentDirRef.current)
      }
      const seriesKey = activeChapterRef.current?.chapter.seriesKey || ''
      if (seriesKey && res.settings.perSeriesProfiles) {
        const loaded = await api.getSeriesProfile(seriesKey).catch(() => null)
        if (activeChapterRef.current?.chapter.seriesKey === seriesKey) {
          setActiveSeriesProfile(loaded)
          setCoverOffset(Boolean(loaded?.coverOffset))
        }
      } else {
        setActiveSeriesProfile(null)
      }
      pushToast(
        interpolate(t.toasts.backupImported, {
          history: String(res.historyCount),
          profiles: String(res.profilesCount),
        }),
        'success',
      )
    },
    [isAndroid, pushToast, refreshHistory, scanLibraryDir, t.toasts.backupImported],
  )

  const handleResetAllSettings = useCallback(() => {
    setAutoScrollPlaying(false)
    setCoverOffset(false)
    setActiveSeriesProfile(null)
    pendingProfileRef.current = null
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
    readerMode: effectiveSettings.readerMode,
    readingDirection: effectiveSettings.readingDirection,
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
        lastDesktopEscAtRef.current = 0
        setActiveModal('none')
      } else if (settingsOpen) {
        lastDesktopEscAtRef.current = 0
        setSettingsOpen(false)
      } else if (thumbnailsOpen) {
        lastDesktopEscAtRef.current = 0
        setThumbnailsOpen(false)
      } else if (isMobileViewport && mobileSidebarOpen) {
        lastDesktopEscAtRef.current = 0
        setMobileSidebarOpen(false)
      } else if (isFullscreen) {
        lastDesktopEscAtRef.current = 0
        void toggleFullscreen()
      } else if (libraryOpen) {
        lastDesktopEscAtRef.current = 0
        setLibraryOpen(false)
      } else if (!platformInfo.isMobile && !standaloneBrowser) {
        const now = performance.now()
        const windowMs = activeChapter ? 1000 : 2000
        if (
          lastDesktopEscAtRef.current > 0 &&
          now - lastDesktopEscAtRef.current < windowMs
        ) {
          lastDesktopEscAtRef.current = 0
          clearAllPendingCloseTimers()
          flushProgress()
          flushSeriesProfile()
          api.windowClose()
          return
        }
        lastDesktopEscAtRef.current = now
        if (activeChapter) {
          void closeChapter(activeChapter.chapter.id)
        } else {
          pushToast(t.toasts.pressEscAgainToExit, 'info', { durationMs: 2000 })
        }
      } else if (activeChapter) {
        lastDesktopEscAtRef.current = 0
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
        effectiveSettings.readerMode,
      )
      flushProgress()
      flushSeriesProfile()
      setAutoScrollPlaying(false)
      setMobileHudHidden(false)
      setActiveChapter(null)
      setActiveSeriesProfile(null)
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
    if (effectiveSettings.readerMode === 'webtoon') {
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
          onChangeReadingStatus={(path, title, sourceType, status) =>
            void handleChangeReadingStatus(path, title, sourceType, status)
          }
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
              onChangeReadingStatus={(path, title, sourceType, status) =>
                void handleChangeReadingStatus(path, title, sourceType, status)
              }
              onPdfCoverSaved={handlePdfCoverSaved}
              onBack={() => setLibraryOpen(false)}
            />
          ) : activeChapter ? (
            <ReaderViewport
            ref={viewportRef}
            t={t}
            chapterContent={activeChapter}
            settings={effectiveSettings}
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
                readerMode={effectiveSettings.readerMode}
                readingDirection={effectiveSettings.readingDirection}
                fitMode={effectiveSettings.fitMode}
                zoom={effectiveSettings.zoom}
                autoScrollPlaying={autoScrollPlaying}
                autoScrollSpeed={effectiveSettings.autoScrollSpeed}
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
                      effectiveSettings.readingDirection === 'rtl' ? 'ltr' : 'rtl',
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
        settings={effectiveSettings}
        coverOffset={coverOffset}
        activeSeriesProfileTitle={
          activeChapter && settings.perSeriesProfiles && activeSeriesProfile
            ? activeSeriesProfile.title ||
              activeChapter.chapter.seriesTitle ||
              activeChapter.chapter.title
            : undefined
        }
        onToggleCoverOffset={handleToggleCoverOffset}
        onUpdateSettings={updateSettings}
        onApplyPreset={handleApplyPreset}
        onUpdateFilters={updateFilters}
        onResetSeriesProfile={() => void handleResetSeriesProfile()}
        onClearCacheDone={(sizeLabel) => void handleClearCacheDone(sizeLabel)}
        onBackupExported={() => pushToast(t.toasts.backupExported, 'success')}
        onBackupImported={(res) => void handleBackupImported(res)}
        onBackupError={(msg) => pushToast(msg || t.toasts.backupImportFailed, 'error')}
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
        onChangeReadingStatus={(path, title, sourceType, status) =>
          void handleChangeReadingStatus(path, title, sourceType, status)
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
