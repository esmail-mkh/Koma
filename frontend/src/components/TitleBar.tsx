import React, { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  ChevronDown,
  Contrast,
  Copy,
  EllipsisVertical,
  FileArchive,
  Files,
  FileText,
  FolderOpen,
  Heart,
  HelpCircle,
  Info,
  Image as ImageIcon,
  Languages,
  LibraryBig,
  Maximize2,
  Menu,
  Minimize2,
  Minus,
  Moon,
  PanelLeft,
  PanelRight,
  SlidersHorizontal,
  Square,
  Sun,
  X,
} from 'lucide-react'
import { useAnimatedMount } from '../hooks/useAnimatedMount'
import { TranslationStrings } from '../i18n'
import { Language, Theme } from '../types/reader'

interface TitleBarProps {
  t: TranslationStrings
  language: Language
  theme: Theme
  version: string
  isMobile: boolean
  isAndroid: boolean
  isMobileViewport: boolean
  canPickFolder: boolean
  hasActiveChapter: boolean
  libraryOpen: boolean
  mobileHudHidden: boolean
  isMaximized: boolean
  isFullscreen: boolean
  zenVisible: boolean
  sidebarOpen: boolean
  activeChapterTitle?: string
  pageLabel?: string
  onToggleSidebar: () => void
  onToggleLibrary: () => void
  onOpenImages: () => void
  onOpenArchives: () => void
  onOpenPdf: () => void
  onOpenFolder: () => void
  onOpenAny: () => void
  onCycleTheme: () => void
  onSelectTheme: (theme: Theme) => void
  onToggleLanguage: () => void
  onToggleSettings: () => void
  onToggleFullscreen: () => void
  onOpenShortcuts: () => void
  onOpenAbout: () => void
  onMinimize: () => void
  onToggleMaximize: () => void
  onClose: () => void
}

const ThemeIcon: React.FC<{ theme: Theme; className?: string }> = ({
  theme,
  className = 'h-3.5 w-3.5',
}) => {
  if (theme === 'light') return <Sun className={`${className} text-amber-500`} />
  if (theme === 'amoled') return <Contrast className={`${className} text-indigo-400`} />
  return <Moon className={`${className} text-indigo-400`} />
}

export const TitleBar: React.FC<TitleBarProps> = ({
  t,
  language,
  theme,
  version,
  isMobile,
  isAndroid,
  isMobileViewport,
  canPickFolder,
  hasActiveChapter,
  libraryOpen,
  mobileHudHidden,
  isMaximized,
  isFullscreen,
  zenVisible,
  sidebarOpen,
  activeChapterTitle,
  pageLabel,
  onToggleSidebar,
  onToggleLibrary,
  onOpenImages,
  onOpenArchives,
  onOpenPdf,
  onOpenFolder,
  onOpenAny,
  onCycleTheme,
  onSelectTheme,
  onToggleLanguage,
  onToggleSettings,
  onToggleFullscreen,
  onOpenShortcuts,
  onOpenAbout,
  onMinimize,
  onToggleMaximize,
  onClose,
}) => {
  const isRTL = language === 'fa'
  const versionLabel = `v${version}`
  const isTouchCompact = isMobile && isMobileViewport
  const overlayHeader = isFullscreen || (isTouchCompact && hasActiveChapter)
  const floatingMobilePill = overlayHeader && isTouchCompact
  const headerVisible = isFullscreen
    ? zenVisible
    : !(isTouchCompact && hasActiveChapter && mobileHudHidden)

  const [openMenuVisible, setOpenMenuVisible] = useState(false)
  const [moreMenuVisible, setMoreMenuVisible] = useState(false)
  const headerRef = useRef<HTMLElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLDivElement>(null)
  const { shouldRender: menuMounted, isEntered: menuEntered } = useAnimatedMount(
    openMenuVisible,
    170,
  )
  const { shouldRender: moreMounted, isEntered: moreEntered } = useAnimatedMount(
    moreMenuVisible,
    170,
  )

  useEffect(() => {
    if (headerVisible) return
    setOpenMenuVisible(false)
    setMoreMenuVisible(false)
    const activeEl = document.activeElement
    if (activeEl instanceof HTMLElement && headerRef.current?.contains(activeEl)) {
      activeEl.blur()
    }
  }, [headerVisible])

  useEffect(() => {
    if (!openMenuVisible && !moreMenuVisible) return
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setOpenMenuVisible(false)
      setMoreMenuVisible(false)
    }
    window.addEventListener('keydown', handleEsc, { capture: true })
    return () => window.removeEventListener('keydown', handleEsc, { capture: true })
  }, [openMenuVisible, moreMenuVisible])

  useEffect(() => {
    if (!openMenuVisible && !moreMenuVisible) return
    const handleOutside = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuVisible(false)
      }
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreMenuVisible(false)
      }
    }
    window.addEventListener('pointerdown', handleOutside)
    return () => window.removeEventListener('pointerdown', handleOutside)
  }, [openMenuVisible, moreMenuVisible])

  const handleHeaderDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (isMobile) return
    const target = e.target as HTMLElement
    if (target.closest('button, a, input, [data-no-drag="true"]')) return
    onToggleMaximize()
  }

  const themeButtonTitle =
    theme === 'dark'
      ? t.titleBar.switchToAmoled
      : theme === 'amoled'
        ? t.titleBar.switchToLight
        : t.titleBar.switchToDark

  const brandAndOpenCluster = (
    <div
      dir={isRTL ? 'rtl' : 'ltr'}
      data-no-drag="true"
      className="wails-no-drag flex shrink-0 items-center gap-1 sm:gap-1.5"
    >
      <button
        type="button"
        onClick={onToggleSidebar}
        title={t.titleBar.toggleSidebar}
        aria-label={t.titleBar.toggleSidebar}
        aria-controls="chapter-sidebar"
        aria-expanded={sidebarOpen}
        className={`group ui-transition flex shrink-0 items-center justify-center rounded-lg border ${
          isTouchCompact ? 'h-10 w-10' : 'h-7 w-7 rounded-md'
        } ${
          sidebarOpen
            ? 'border-[var(--border-strong)] bg-[var(--bg-active)] text-[var(--accent-primary)]'
            : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        <span className="flex items-center justify-center transition-transform duration-150 group-active:scale-90">
          {isMobileViewport ? (
            <Menu className={isTouchCompact ? 'h-5 w-5' : 'h-4 w-4'} />
          ) : isRTL ? (
            <PanelRight className="h-4 w-4" />
          ) : (
            <PanelLeft className="h-4 w-4" />
          )}
        </span>
      </button>

      {!(isMobileViewport && hasActiveChapter) && (
        <div className="hidden min-[360px]:flex shrink-0 items-center gap-1.5 px-1 select-none sm:gap-2 sm:px-1.5">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-indigo-500 via-violet-500 to-rose-500 text-white shadow-sm">
            <BookOpen className="h-3.5 w-3.5" />
          </div>
          <span className="hidden min-[440px]:inline whitespace-nowrap text-[13px] font-bold tracking-tight text-[var(--text-primary)]">
            {t.appName}
          </span>
        </div>
      )}

      {!isMobileViewport && (
        <div className="mx-0.5 h-4 w-px bg-[var(--border-hairline)]" />
      )}

      {/* Quick Open Dropdown */}
      <div ref={menuRef} className={isMobileViewport ? 'shrink-0' : 'relative shrink-0'}>
        <button
          type="button"
          onClick={() => {
            setMoreMenuVisible(false)
            setOpenMenuVisible((v) => !v)
          }}
          title={t.titleBar.openMenu}
          aria-label={t.titleBar.openMenu}
          className={`group ui-transition flex shrink-0 items-center border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs font-medium whitespace-nowrap text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] ${
            isTouchCompact ? 'h-9 rounded-lg px-2.5' : 'h-7 rounded-md px-2 max-[359px]:px-1.5 min-[440px]:px-2.5'
          }`}
        >
          <span className="flex items-center gap-1 transition-transform duration-150 group-active:scale-[0.97] sm:gap-1.5">
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
            {!(isMobileViewport && hasActiveChapter) && (
              <span className="hidden min-[440px]:inline">{t.titleBar.openMenu}</span>
            )}
            <ChevronDown
              className={`hidden min-[340px]:block h-3 w-3 shrink-0 text-[var(--text-muted)] ui-transition ${
                openMenuVisible ? 'rotate-180' : ''
              }`}
            />
          </span>
        </button>

        {menuMounted && (
          <div
            dir={isRTL ? 'rtl' : 'ltr'}
            className={`glass-panel absolute z-50 w-64 max-w-[calc(100vw-1rem)] rounded-2xl border border-[var(--glass-border)] p-1.5 transition-[transform,translate,scale,opacity] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isMobileViewport
                ? isRTL
                  ? 'top-full right-2 mt-2'
                  : 'top-full left-2 mt-2'
                : isRTL
                  ? 'top-9 right-0'
                  : 'top-9 left-0'
            } ${isRTL ? 'origin-top-right' : 'origin-top-left'} ${
              menuEntered
                ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
                : 'pointer-events-none -translate-y-1.5 scale-95 opacity-0'
            }`}
          >
            {canPickFolder && isAndroid && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuVisible(false)
                    onOpenFolder()
                  }}
                  className="group ui-transition flex min-h-[40px] w-full items-center rounded-lg px-2.5 py-2 text-start text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <span className="flex w-full items-center gap-2.5 transition-transform duration-150 group-active:scale-[0.98]">
                    <FolderOpen className="h-4 w-4 shrink-0 text-rose-400" />
                    <span className="flex-1 truncate">{t.fileManager.title}</span>
                  </span>
                </button>
                <div className="my-1 h-px bg-[var(--border-hairline)]" />
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setOpenMenuVisible(false)
                onOpenAny()
              }}
              className="group ui-transition flex min-h-[38px] w-full items-center rounded-lg px-2.5 py-2 text-start text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <span className="flex w-full items-center gap-2.5 transition-transform duration-150 group-active:scale-[0.98]">
                <Files className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                <span className="flex-1 truncate">{t.titleBar.openAny}</span>
                {!isMobile && (
                  <span className="tabular-mono text-[11px] text-[var(--text-muted)]" dir="ltr">
                    Ctrl+O
                  </span>
                )}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenuVisible(false)
                onOpenImages()
              }}
              className="group ui-transition flex min-h-[38px] w-full items-center rounded-lg px-2.5 py-2 text-start text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <span className="flex w-full items-center gap-2.5 transition-transform duration-150 group-active:scale-[0.98]">
                <ImageIcon className="h-4 w-4 shrink-0 text-sky-400" />
                <span className="flex-1 truncate">{t.titleBar.openImages}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenuVisible(false)
                onOpenArchives()
              }}
              className="group ui-transition flex min-h-[38px] w-full items-center rounded-lg px-2.5 py-2 text-start text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <span className="flex w-full items-center gap-2.5 transition-transform duration-150 group-active:scale-[0.98]">
                <FileArchive className="h-4 w-4 shrink-0 text-amber-400" />
                <span className="flex-1 truncate">{t.titleBar.openArchives}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenuVisible(false)
                onOpenPdf()
              }}
              className="group ui-transition flex min-h-[38px] w-full items-center rounded-lg px-2.5 py-2 text-start text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <span className="flex w-full items-center gap-2.5 transition-transform duration-150 group-active:scale-[0.98]">
                <FileText className="h-4 w-4 shrink-0 text-emerald-400" />
                <span className="flex-1 truncate">{t.titleBar.openPdf}</span>
              </span>
            </button>

            {canPickFolder && !isAndroid && (
              <>
                <div className="my-1 h-px bg-[var(--border-hairline)]" />
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuVisible(false)
                    onOpenFolder()
                  }}
                  className="group ui-transition flex min-h-[38px] w-full items-center rounded-lg px-2.5 py-2 text-start text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <span className="flex w-full items-center gap-2.5 transition-transform duration-150 group-active:scale-[0.98]">
                    <FolderOpen className="h-4 w-4 shrink-0 text-rose-400" />
                    <span className="flex-1 truncate">{t.titleBar.openFolder}</span>
                    {!isMobile && (
                      <span className="tabular-mono text-[11px] text-[var(--text-muted)]" dir="ltr">
                        Ctrl+Shift+O
                      </span>
                    )}
                  </span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {canPickFolder && (
        <button
          type="button"
          onClick={() => {
            setOpenMenuVisible(false)
            setMoreMenuVisible(false)
            onToggleLibrary()
          }}
          title={t.titleBar.library}
          aria-label={t.titleBar.library}
          aria-pressed={libraryOpen}
          className={`group ui-transition flex shrink-0 items-center gap-1.5 border font-medium whitespace-nowrap ${
            isTouchCompact
              ? 'h-9 rounded-lg px-2'
              : 'h-7 rounded-md px-2 max-[359px]:px-1.5'
          } ${
            libraryOpen
              ? 'border-[var(--accent-primary-40)] bg-[var(--bg-active)] text-[var(--accent-primary)]'
              : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <LibraryBig className="h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-active:scale-90" />
          {!(isMobileViewport && hasActiveChapter) && (
            <span className="hidden min-[520px]:inline text-xs">{t.library.title}</span>
          )}
        </button>
      )}
    </div>
  )

  const utilitiesCluster = (
    <div
      dir={isRTL ? 'rtl' : 'ltr'}
      data-no-drag="true"
      className="wails-no-drag flex shrink-0 items-center gap-0.5 sm:gap-1"
    >
      {!isMobileViewport && (
        <>
          <button
            type="button"
            onClick={onToggleLanguage}
            title={t.titleBar.switchLanguage}
            aria-label={t.titleBar.switchLanguage}
            className="group ui-transition flex h-7 shrink-0 items-center rounded-md px-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <span className="flex items-center gap-1 transition-transform duration-150 group-active:scale-90">
              <Languages className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
              <span className="tabular-mono text-[11px] uppercase">
                {language === 'en' ? 'EN' : 'FA'}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={onCycleTheme}
            title={themeButtonTitle}
            aria-label={themeButtonTitle}
            className="group ui-transition flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <span className="flex h-3.5 w-3.5 items-center justify-center transition-transform duration-150 group-active:scale-90">
              <ThemeIcon theme={theme} className="h-3.5 w-3.5" />
            </span>
          </button>
        </>
      )}

      <button
        type="button"
        onClick={onToggleSettings}
        title={t.titleBar.settings}
        aria-label={t.titleBar.settings}
        className={`group ui-transition flex shrink-0 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] ${
          isTouchCompact ? 'h-10 w-10 rounded-lg' : 'h-7 w-7 rounded-md'
        }`}
      >
        <SlidersHorizontal
          className={`${isTouchCompact ? 'h-5 w-5' : 'h-3.5 w-3.5'} transition-transform duration-150 group-active:scale-90`}
        />
      </button>

      {!isMobile && !isMobileViewport && (
        <>
          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? t.titleBar.fullscreenExit : t.titleBar.fullscreenEnter}
            aria-label={isFullscreen ? t.titleBar.fullscreenExit : t.titleBar.fullscreenEnter}
            className={`group ui-transition flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
              isFullscreen
                ? 'bg-[var(--bg-active)] text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="flex items-center justify-center transition-transform duration-150 group-active:scale-90">
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenShortcuts}
            title={t.titleBar.shortcuts}
            aria-label={t.titleBar.shortcuts}
            className="group ui-transition flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <HelpCircle className="h-3.5 w-3.5 transition-transform duration-150 group-active:scale-90" />
          </button>

          <button
            type="button"
            onClick={onOpenAbout}
            title={t.about.donateLabel}
            aria-label={t.about.donateLabel}
            className="group ui-transition flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-rose-400 hover:bg-rose-500/12 hover:text-rose-300"
          >
            <Heart
              className="h-3.5 w-3.5 transition-transform duration-150 group-hover:scale-110 group-active:scale-90"
              fill="currentColor"
            />
          </button>
        </>
      )}

      {!isMobileViewport ? (
        <button
          type="button"
          onClick={onOpenAbout}
          title={t.titleBar.about}
          aria-label={`${t.titleBar.about} (${versionLabel})`}
          className="group ui-transition flex h-7 shrink-0 items-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <span className="flex items-center gap-1.5 transition-transform duration-150 group-active:scale-95">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gradient-to-r from-indigo-400 to-rose-400" />
            <span dir="ltr" className="tabular-mono whitespace-nowrap">
              {versionLabel}
            </span>
          </span>
        </button>
      ) : (
        <div ref={moreRef} className={isMobileViewport ? 'shrink-0' : 'relative shrink-0'}>
          <button
            type="button"
            onClick={() => {
              setOpenMenuVisible(false)
              setMoreMenuVisible((v) => !v)
            }}
            title={t.titleBar.moreActions}
            aria-label={t.titleBar.moreActions}
            className={`group ui-transition flex shrink-0 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] ${
              isTouchCompact ? 'h-10 w-10 rounded-lg' : 'h-7 w-7 rounded-md'
            }`}
          >
            <EllipsisVertical
              className={`${isTouchCompact ? 'h-5 w-5' : 'h-4 w-4'} transition-transform duration-150 group-active:scale-90`}
            />
          </button>

          {moreMounted && (
            <div
              dir={isRTL ? 'rtl' : 'ltr'}
              className={`glass-panel absolute top-full z-50 mt-2 w-60 max-w-[calc(100vw-1rem)] rounded-2xl border border-[var(--glass-border)] p-1.5 transition-[transform,translate,scale,opacity] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isMobileViewport
                  ? isRTL
                    ? 'left-2 origin-top-left'
                    : 'right-2 origin-top-right'
                  : isRTL
                    ? 'left-0 origin-top-left'
                    : 'right-0 origin-top-right'
              } ${
                moreEntered
                  ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
                  : 'pointer-events-none -translate-y-1.5 scale-95 opacity-0'
              }`}
            >
              {/* Quick 3-theme switcher */}
              <div className="mb-1.5 grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
                {(['light', 'dark', 'amoled'] as Theme[]).map((item) => {
                  const active = theme === item
                  const label =
                    item === 'light'
                      ? t.settings.themeLight
                      : item === 'amoled'
                        ? t.settings.themeAmoled
                        : t.settings.themeDark
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => onSelectTheme(item)}
                      className={`ui-transition flex min-h-[34px] items-center justify-center gap-1 rounded-md text-[11px] font-semibold ${
                        active
                          ? 'bg-[var(--bg-elevated-solid)] text-[var(--accent-primary)] shadow-xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <ThemeIcon theme={item} className="h-3 w-3" />
                      <span>{label}</span>
                    </button>
                  )
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  setMoreMenuVisible(false)
                  onToggleLanguage()
                }}
                className="ui-transition flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <Languages className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                <span className="flex-1 truncate">{t.titleBar.switchLanguage}</span>
                <span className="tabular-mono text-[11px] uppercase text-[var(--text-muted)]">
                  {language === 'en' ? 'EN → FA' : 'FA → EN'}
                </span>
              </button>

              {!isMobile && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuVisible(false)
                      onToggleFullscreen()
                    }}
                    className="ui-transition flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    {isFullscreen ? (
                      <Minimize2 className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                    ) : (
                      <Maximize2 className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                    )}
                    <span className="flex-1 truncate">
                      {isFullscreen ? t.titleBar.fullscreenExit : t.titleBar.fullscreenEnter}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuVisible(false)
                      onOpenShortcuts()
                    }}
                    className="ui-transition flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <HelpCircle className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                    <span className="flex-1 truncate">{t.titleBar.shortcuts}</span>
                  </button>
                </>
              )}

              <div className="my-1 h-px bg-[var(--border-hairline)]" />

              <button
                type="button"
                onClick={() => {
                  setMoreMenuVisible(false)
                  onOpenAbout()
                }}
                className="ui-transition flex min-h-[40px] w-full items-center gap-2.5 rounded-lg bg-rose-500/[0.07] px-2.5 py-2 text-start text-xs font-semibold text-rose-400 hover:bg-rose-500/15"
              >
                <Heart className="h-4 w-4 shrink-0 text-rose-400" fill="currentColor" />
                <span className="flex-1 truncate">{t.about.donateLabel}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreMenuVisible(false)
                  onOpenAbout()
                }}
                className="ui-transition flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <Info className="h-4 w-4 shrink-0 text-indigo-400" />
                <span className="flex-1 truncate">{t.titleBar.about}</span>
                <span dir="ltr" className="tabular-mono text-[11px] text-[var(--text-muted)]">
                  {versionLabel}
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )

  const windowControls = (
    <div
      dir="ltr"
      data-no-drag="true"
      className="wails-no-drag flex h-full shrink-0 items-stretch border-l border-[var(--border-hairline)]"
    >
      <button
        type="button"
        onClick={onMinimize}
        title={t.titleBar.minimize}
        aria-label={t.titleBar.minimize}
        className="group ui-transition flex h-full w-7 min-[321px]:w-8 min-[400px]:w-11 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <Minus className="h-3.5 w-3.5 transition-transform duration-150 group-active:scale-90" />
      </button>
      <button
        type="button"
        onClick={onToggleMaximize}
        title={isMaximized ? t.titleBar.restore : t.titleBar.maximize}
        aria-label={isMaximized ? t.titleBar.restore : t.titleBar.maximize}
        className="group ui-transition flex h-full w-7 min-[321px]:w-8 min-[400px]:w-11 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <span className="flex items-center justify-center transition-transform duration-150 group-active:scale-90">
          {isMaximized ? (
            <Copy className="h-3 w-3 rotate-180" />
          ) : (
            <Square className="h-3 w-3" />
          )}
        </span>
      </button>
      <button
        type="button"
        onClick={onClose}
        title={t.titleBar.close}
        aria-label={t.titleBar.close}
        className="group ui-transition flex h-full w-7 min-[321px]:w-8 min-[400px]:w-11 items-center justify-center text-[var(--text-secondary)] hover:bg-rose-600 hover:text-white"
      >
        <X className="h-4 w-4 transition-transform duration-150 group-active:scale-90" />
      </button>
    </div>
  )

  const centerTitleBlock = activeChapterTitle ? (
    <div
      dir={isRTL ? 'rtl' : 'ltr'}
      className={`flex min-w-0 items-center justify-center gap-1.5 text-xs ${
        isMobileViewport ? 'flex-1 px-1 min-[360px]:px-1.5' : 'max-w-[38vw] flex-1 px-3'
      }`}
    >
      <span className="truncate font-medium text-[var(--text-primary)]">
        {activeChapterTitle}
      </span>
      {pageLabel && (
        <span
          className="tabular-mono hidden min-[360px]:inline-block shrink-0 rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]"
          dir="ltr"
        >
          {pageLabel}
        </span>
      )}
    </div>
  ) : (
    <div className="min-w-0 flex-1" />
  )

  return (
    <header
      ref={headerRef}
      dir="ltr"
      aria-hidden={!headerVisible}
      inert={!headerVisible || undefined}
      onDoubleClick={isMobile ? undefined : handleHeaderDoubleClick}
      className={`${
        isMobile ? 'wails-no-drag' : 'wails-drag'
      } isolate z-40 shrink-0 transition-[transform,translate,opacity,visibility] duration-200 ${
        floatingMobilePill
          ? `fixed top-[calc(0.5rem+var(--koma-safe-top))] left-2.5 right-2.5 rounded-2xl border border-[var(--glass-border)] ${
              headerVisible
                ? 'visible translate-y-0 opacity-100'
                : 'invisible pointer-events-none -translate-y-[calc(100%+1.75rem)] opacity-0'
            }`
          : overlayHeader
            ? `fixed top-0 left-0 right-0 w-full border-b border-[var(--glass-border)] ${
                isMobile ? 'pt-[var(--koma-safe-top)] ' : ''
              }${
                headerVisible
                  ? 'visible translate-y-0 opacity-100'
                  : 'invisible pointer-events-none -translate-y-full opacity-0'
              }`
            : `relative w-full border-b border-[var(--glass-border)] ${
                isMobile ? 'pt-[var(--koma-safe-top)]' : ''
              }`
      }`}
    >
      {/* Decoupled glass backdrop layer so nested dropdown menus blur the canvas cleanly */}
      <div
        aria-hidden="true"
        className="glass-bar pointer-events-none absolute inset-0 -z-10 rounded-[inherit]"
      />

      <div
        className={`flex w-full items-center justify-between gap-1 ${
          isTouchCompact ? 'h-12' : 'h-10'
        }`}
      >
        {isRTL ? (
          <>
            <div className="flex shrink-0 items-center pl-1 min-[360px]:pl-1.5 sm:pl-2">
              {utilitiesCluster}
            </div>
            {centerTitleBlock}
            <div className="flex shrink-0 items-center pr-1 min-[360px]:pr-1.5 sm:pr-2">
              {brandAndOpenCluster}
            </div>
          </>
        ) : (
          <>
            <div className="flex shrink-0 items-center pl-1 min-[360px]:pl-1.5 sm:pl-2">
              {brandAndOpenCluster}
            </div>
            {centerTitleBlock}
            <div
              className={`flex shrink-0 items-center ${
                isMobile ? 'pr-1 min-[360px]:pr-1.5 sm:pr-2' : 'pr-1 min-[360px]:pr-1.5'
              }`}
            >
              {utilitiesCluster}
            </div>
          </>
        )}

        {!isMobile && windowControls}
      </div>
    </header>
  )
}
