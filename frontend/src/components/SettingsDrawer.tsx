import React, { useCallback, useEffect, useState } from 'react'
import {
  BookOpen,
  Columns2,
  Contrast,
  HardDrive,
  Languages,
  Moon,
  RotateCcw,
  ScrollText,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '../api/wailsBridge'
import { TranslationStrings } from '../i18n'
import { useAnimatedMount } from '../hooks/useAnimatedMount'
import { useDrawerCloseSwipe } from '../hooks/useSidebarSwipe'
import {
  DEFAULT_FILTERS,
  FitMode,
  ImageFilters,
  Language,
  OrientationLock,
  ReaderMode,
  ReaderSettings,
  ReadingDirection,
  StorageStats,
  TempCacheStats,
  Theme,
} from '../types/reader'

interface SettingsDrawerProps {
  t: TranslationStrings
  isOpen: boolean
  isAndroid: boolean
  settings: ReaderSettings
  coverOffset: boolean
  onToggleCoverOffset: () => void
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void
  onApplyPreset: (presetName: string, patch: Partial<ReaderSettings>) => void
  onUpdateFilters: (patch: Partial<ImageFilters>) => void
  onClearCacheDone: (freedLabel: string) => void
  onResetAllSettings: () => void
  onClose: () => void
}

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

interface SwitchRowProps {
  label: string
  checked: boolean
  onChange: (next: boolean) => void
}

const SwitchRow: React.FC<SwitchRowProps> = ({ label, checked, onChange }) => (
  <label className="flex cursor-pointer items-center justify-between gap-3 py-1.5 select-none">
    <span className="text-xs text-[var(--text-secondary)]">{label}</span>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`ui-transition relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 active:scale-95 ${
        checked
          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]'
          : 'border-[var(--border-strong)] bg-[var(--bg-subtle)]'
      }`}
    >
      <span
        className={`h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
          checked ? 'ltr:translate-x-4 rtl:-translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  </label>
)

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  t,
  isOpen,
  isAndroid,
  settings,
  coverOffset,
  onToggleCoverOffset,
  onUpdateSettings,
  onApplyPreset,
  onUpdateFilters,
  onClearCacheDone,
  onResetAllSettings,
  onClose,
}) => {
  const { shouldRender, isEntered } = useAnimatedMount(isOpen, 250)
  const isRTL = settings.language === 'fa'
  const drawerCloseSwipe = useDrawerCloseSwipe(
    isOpen,
    isRTL ? 'left' : 'right',
    onClose,
  )
  const [storageStats, setStorageStats] = useState<StorageStats>({
    cachePages: 0,
    cacheBytes: 0,
    coversBytes: 0,
  })
  const [tempStats, setTempStats] = useState<TempCacheStats>({ bytes: 0, files: 0 })
  const [clearingCache, setClearingCache] = useState(false)

  const refreshStats = useCallback(async () => {
    try {
      const stats = await api.getStorageStats()
      setStorageStats(stats)
    } catch {
      // ignore
    }
    if (isAndroid) {
      setTempStats(api.android.getTempCacheStats())
    }
  }, [isAndroid])

  useEffect(() => {
    if (isOpen) {
      void refreshStats()
    }
  }, [isOpen, refreshStats])

  const handleClearCache = async () => {
    setClearingCache(true)
    try {
      const beforeRam = storageStats.cacheBytes
      await api.clearCache()
      let freedTemp = 0
      if (isAndroid) {
        const cleared = api.android.clearTempCache()
        freedTemp = cleared.bytes
      }
      await refreshStats()
      onClearCacheDone(formatSize(beforeRam + freedTemp))
    } finally {
      setClearingCache(false)
    }
  }

  if (!shouldRender) return null

  const presets: {
    id: string
    label: string
    active: boolean
    patch: Partial<ReaderSettings>
  }[] = [
    {
      id: 'webtoon',
      label: t.settings.presetWebtoon,
      active: settings.readerMode === 'webtoon' && settings.pageGap === 0,
      patch: {
        readerMode: 'webtoon',
        fitMode: 'width',
        pageGap: 0,
        maxContentWidth: 820,
      },
    },
    {
      id: 'manga-rtl',
      label: t.settings.presetMangaRtl,
      active: settings.readerMode === 'single' && settings.readingDirection === 'rtl',
      patch: {
        readerMode: 'single',
        readingDirection: 'rtl',
        fitMode: 'height',
        pageGap: 8,
      },
    },
    {
      id: 'comic-ltr',
      label: t.settings.presetComicLtr,
      active: settings.readerMode === 'double' && settings.readingDirection === 'ltr',
      patch: {
        readerMode: 'double',
        readingDirection: 'ltr',
        fitMode: 'height',
        pageGap: 8,
      },
    },
  ]

  const modeOptions: { id: ReaderMode; label: string; icon: React.ReactNode }[] = [
    { id: 'webtoon', label: t.settings.modeWebtoon, icon: <ScrollText className="h-3.5 w-3.5" /> },
    { id: 'single', label: t.settings.modeSingle, icon: <BookOpen className="h-3.5 w-3.5" /> },
    { id: 'double', label: t.settings.modeDouble, icon: <Columns2 className="h-3.5 w-3.5" /> },
  ]

  const fitOptions: { id: FitMode; label: string }[] = [
    { id: 'width', label: t.settings.fitWidth },
    { id: 'height', label: t.settings.fitHeight },
    { id: 'original', label: t.settings.fitOriginal },
    { id: 'custom', label: t.settings.fitCustom },
  ]

  return (
    <div
      {...drawerCloseSwipe}
      aria-hidden={!isOpen}
      className={`fixed inset-0 z-40 flex justify-end ${
        isEntered ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      style={{ touchAction: 'pan-y' }}
    >
      <div
        onClick={onClose}
        className={`fixed inset-0 bg-black/35 backdrop-blur-[2px] transition-opacity duration-200 ease-out ${
          isEntered ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <aside
        className={`glass-panel relative z-50 flex h-full w-80 max-w-[92vw] flex-col ltr:border-l rtl:border-r border-[var(--glass-border)] pt-[var(--koma-safe-top)] pb-[var(--koma-safe-bottom)] transition-[transform,translate,opacity] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isEntered
            ? 'translate-x-0 opacity-100'
            : 'ltr:translate-x-full rtl:-translate-x-full opacity-95'
        }`}
        style={{ touchAction: 'pan-y' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            {t.settings.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            title={t.settings.close}
            aria-label={t.settings.close}
            className="ui-transition flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-90"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div
          className="scrollbar-thin flex-1 divide-y divide-[var(--border-hairline)] overflow-y-auto overflow-x-hidden overscroll-x-none px-4"
          style={{ touchAction: 'pan-y' }}
        >
          {/* Quick Presets */}
          <section className="space-y-2.5 py-4">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <span>{t.settings.presetsSection}</span>
            </h3>
            <div className="grid grid-cols-3 gap-1.5">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onApplyPreset(preset.label, preset.patch)}
                  className={`ui-transition rounded-xl border px-2 py-2 text-[11px] font-semibold active:scale-[0.97] ${
                    preset.active
                      ? 'border-[var(--accent-primary-40)] bg-[var(--bg-active)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </section>

          {/* Layout & Direction */}
          <section className="space-y-3 py-4">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              {t.settings.readingModeSection}
            </h3>

            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1">
              {modeOptions.map((opt) => {
                const active = settings.readerMode === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ readerMode: opt.id })}
                    className={`ui-transition flex flex-col items-center justify-center gap-1 rounded-lg py-2 text-[11px] font-semibold active:scale-[0.97] ${
                      active
                        ? 'bg-[var(--bg-elevated-solid)] text-[var(--accent-primary)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                  </button>
                )
              })}
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-[var(--text-secondary)]">
                {t.settings.directionLabel}
              </span>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1">
                {(['ltr', 'rtl'] as ReadingDirection[]).map((dir) => {
                  const active = settings.readingDirection === dir
                  return (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => onUpdateSettings({ readingDirection: dir })}
                      className={`ui-transition rounded-lg py-1.5 text-[11px] font-semibold active:scale-[0.97] ${
                        active
                          ? 'bg-[var(--bg-elevated-solid)] text-[var(--accent-primary)] shadow-xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {dir === 'ltr' ? t.settings.directionLtr : t.settings.directionRtl}
                    </button>
                  )
                })}
              </div>
            </div>

            {settings.readerMode === 'double' && (
              <SwitchRow
                label={t.settings.coverOffsetLabel}
                checked={coverOffset}
                onChange={onToggleCoverOffset}
              />
            )}
          </section>

          {/* Zoom & Spacing */}
          <section className="space-y-3 py-4">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              {t.settings.zoomFitSection}
            </h3>

            <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1">
              {fitOptions.map((opt) => {
                const active = settings.fitMode === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ fitMode: opt.id })}
                    className={`ui-transition rounded-lg py-1.5 text-[11px] font-semibold active:scale-[0.97] ${
                      active
                        ? 'bg-[var(--bg-elevated-solid)] text-[var(--accent-primary)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  {t.settings.zoomLevel}
                </span>
                <span dir="ltr" className="tabular-mono text-[var(--accent-primary)]">
                  {Math.round(settings.zoom)}%
                </span>
              </div>
              <input
                type="range"
                min={25}
                max={300}
                step={5}
                value={settings.zoom}
                onChange={(e) =>
                  onUpdateSettings({
                    fitMode: 'custom',
                    zoom: Number(e.target.value),
                  })
                }
                className="mr-slider w-full"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  {t.settings.maxWidth}
                </span>
                {settings.maxContentWidth >= 1800 ? (
                  <span className="font-medium text-[var(--text-primary)]">
                    {t.settings.fullWidth}
                  </span>
                ) : (
                  <span dir="ltr" className="tabular-mono text-[var(--text-primary)]">
                    {settings.maxContentWidth}px
                  </span>
                )}
              </div>
              <input
                type="range"
                min={480}
                max={1800}
                step={40}
                value={Math.max(480, Math.min(1800, settings.maxContentWidth || 960))}
                onChange={(e) =>
                  onUpdateSettings({ maxContentWidth: Number(e.target.value) })
                }
                className="mr-slider w-full"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  {t.settings.pageGap}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ pageGap: 0 })}
                    className={`ui-transition rounded px-1.5 py-0.5 text-[10px] font-semibold active:scale-[0.97] ${
                      settings.pageGap === 0
                        ? 'bg-[var(--bg-active)] text-[var(--accent-primary)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t.settings.seamlessGap}
                  </button>
                  <span dir="ltr" className="tabular-mono text-[var(--text-primary)]">
                    {settings.pageGap}px
                  </span>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={40}
                step={2}
                value={settings.pageGap}
                onChange={(e) => onUpdateSettings({ pageGap: Number(e.target.value) })}
                className="mr-slider w-full"
              />
            </div>
          </section>

          {/* Auto-Scroll */}
          <section className="space-y-2.5 py-4">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              {t.settings.autoScrollSection}
            </h3>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  {t.settings.scrollSpeed}
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)]">
                  <span dir="ltr" className="tabular-mono">
                    {Math.round(settings.autoScrollSpeed)}
                  </span>
                  <span>{t.hud.pxPerSec}</span>
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={600}
                step={10}
                value={settings.autoScrollSpeed}
                onChange={(e) =>
                  onUpdateSettings({ autoScrollSpeed: Number(e.target.value) })
                }
                className="mr-slider w-full"
              />
            </div>
          </section>

          {/* Eye-Care & Image Filters */}
          <section className="space-y-3 py-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                {t.settings.filtersSection}
              </h3>
              <button
                type="button"
                onClick={() => onUpdateFilters({ ...DEFAULT_FILTERS })}
                className="ui-transition inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.97]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>{t.settings.resetFilters}</span>
              </button>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  {t.settings.brightness}
                </span>
                <span dir="ltr" className="tabular-mono text-[var(--text-primary)]">
                  {settings.filters.brightness}%
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={150}
                step={5}
                value={settings.filters.brightness}
                onChange={(e) =>
                  onUpdateFilters({ brightness: Number(e.target.value) })
                }
                className="mr-slider w-full"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  {t.settings.contrast}
                </span>
                <span dir="ltr" className="tabular-mono text-[var(--text-primary)]">
                  {settings.filters.contrast}%
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={150}
                step={5}
                value={settings.filters.contrast}
                onChange={(e) =>
                  onUpdateFilters({ contrast: Number(e.target.value) })
                }
                className="mr-slider w-full"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  {t.settings.warmth}
                </span>
                <span dir="ltr" className="tabular-mono text-[var(--text-primary)]">
                  {settings.filters.warmth}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                step={5}
                value={settings.filters.warmth}
                onChange={(e) =>
                  onUpdateFilters({ warmth: Number(e.target.value) })
                }
                className="mr-slider w-full"
              />
            </div>

            <div className="pt-1">
              <SwitchRow
                label={t.settings.grayscale}
                checked={settings.filters.grayscale}
                onChange={(grayscale) => onUpdateFilters({ grayscale })}
              />
              <SwitchRow
                label={t.settings.invert}
                checked={settings.filters.invert}
                onChange={(invert) => onUpdateFilters({ invert })}
              />
            </div>
          </section>

          {/* Behavior */}
          <section className="space-y-1 py-4">
            <h3 className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
              {t.settings.behaviorSection}
            </h3>
            {!isAndroid && (
              <SwitchRow
                label={t.settings.autoDiscoverSiblings}
                checked={settings.autoDiscoverSiblings}
                onChange={(autoDiscoverSiblings) =>
                  onUpdateSettings({ autoDiscoverSiblings })
                }
              />
            )}
            <SwitchRow
              label={t.settings.autoNextChapter}
              checked={settings.autoNextChapter}
              onChange={(autoNextChapter) =>
                onUpdateSettings({ autoNextChapter })
              }
            />
            <SwitchRow
              label={t.settings.showPageNumbers}
              checked={settings.showPageNumbers}
              onChange={(showPageNumbers) =>
                onUpdateSettings({ showPageNumbers })
              }
            />
            {isAndroid && (
              <>
                <SwitchRow
                  label={t.settings.keepScreenOn}
                  checked={settings.keepScreenOn}
                  onChange={(keepScreenOn) => onUpdateSettings({ keepScreenOn })}
                />
                <SwitchRow
                  label={t.settings.volumeKeyPaging}
                  checked={settings.volumeKeyPaging}
                  onChange={(volumeKeyPaging) =>
                    onUpdateSettings({ volumeKeyPaging })
                  }
                />
                <SwitchRow
                  label={t.settings.immersiveMode}
                  checked={settings.immersiveMode}
                  onChange={(immersiveMode) =>
                    onUpdateSettings({ immersiveMode })
                  }
                />
                <SwitchRow
                  label={t.settings.showStatusOverlay}
                  checked={settings.showStatusOverlay}
                  onChange={(showStatusOverlay) =>
                    onUpdateSettings({ showStatusOverlay })
                  }
                />

                <div className="space-y-1.5 pt-2">
                  <span className="text-xs text-[var(--text-secondary)]">
                    {t.settings.orientationLockLabel}
                  </span>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1">
                    {(
                      [
                        { id: 'auto', label: t.settings.orientationAuto },
                        { id: 'portrait', label: t.settings.orientationPortrait },
                        { id: 'landscape', label: t.settings.orientationLandscape },
                      ] as { id: OrientationLock; label: string }[]
                    ).map((opt) => {
                      const active = settings.orientationLock === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ orientationLock: opt.id })}
                          className={`ui-transition rounded-lg py-1.5 text-[11px] font-semibold active:scale-[0.97] ${
                            active
                              ? 'bg-[var(--bg-elevated-solid)] text-[var(--accent-primary)] shadow-xs'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </>
            )}
          </section>

          {/* Appearance & Language */}
          <section className="space-y-3 py-4">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              {t.settings.appearanceSection}
            </h3>

            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1">
              {(['light', 'dark', 'amoled'] as Theme[]).map((th) => {
                const active = settings.theme === th
                const label =
                  th === 'light'
                    ? t.settings.themeLight
                    : th === 'amoled'
                      ? t.settings.themeAmoled
                      : t.settings.themeDark
                return (
                  <button
                    key={th}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: th })}
                    className={`ui-transition flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold active:scale-[0.97] ${
                      active
                        ? 'bg-[var(--bg-elevated-solid)] text-[var(--accent-primary)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {th === 'dark' ? (
                      <Moon className="h-3.5 w-3.5" />
                    ) : th === 'amoled' ? (
                      <Contrast className="h-3.5 w-3.5" />
                    ) : (
                      <Sun className="h-3.5 w-3.5" />
                    )}
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1">
              {(['en', 'fa'] as Language[]).map((lang) => {
                const active = settings.language === lang
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => onUpdateSettings({ language: lang })}
                    className={`ui-transition flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold active:scale-[0.97] ${
                      active
                        ? 'bg-[var(--bg-elevated-solid)] text-[var(--accent-primary)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Languages className="h-3.5 w-3.5" />
                    <span>{lang === 'en' ? 'English' : 'فارسی'}</span>
                  </button>
                )
              })}
            </div>

            <SwitchRow
              label={t.settings.glassmorphismLabel}
              checked={settings.glassmorphism}
              onChange={(v) => onUpdateSettings({ glassmorphism: v })}
            />
          </section>

          {/* Storage & Cache */}
          <section className="space-y-3 py-4">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <HardDrive className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <span>{t.settings.storageSection}</span>
            </h3>

            <div className="glass-card space-y-1.5 rounded-xl border border-[var(--glass-border)] p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-secondary)]">{t.settings.ramCacheLabel}</span>
                <span dir="ltr" className="tabular-mono font-semibold text-[var(--text-primary)]">
                  {formatSize(storageStats.cacheBytes)}
                </span>
              </div>
              {isAndroid && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-secondary)]">{t.settings.tempCacheLabel}</span>
                  <span dir="ltr" className="tabular-mono font-semibold text-[var(--text-primary)]">
                    {formatSize(tempStats.bytes)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-secondary)]">{t.settings.coversCacheLabel}</span>
                <span dir="ltr" className="tabular-mono font-semibold text-[var(--text-primary)]">
                  {formatSize(storageStats.coversBytes)}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={clearingCache}
              onClick={() => void handleClearCache()}
              className="ui-transition flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400 active:scale-[0.98] disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{clearingCache ? t.settings.clearingCache : t.settings.clearCacheBtn}</span>
            </button>

            <button
              type="button"
              onClick={onResetAllSettings}
              className="ui-transition flex min-h-[36px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-transparent px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.98]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t.settings.resetAllSettings}</span>
            </button>
          </section>
        </div>
      </aside>
    </div>
  )
}
