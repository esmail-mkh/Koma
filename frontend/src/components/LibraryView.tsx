import React, { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  LibraryBig,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { usePdfLibraryCovers } from '../hooks/usePdfLibraryCovers'
import { interpolate, TranslationStrings } from '../i18n'
import { Language, LibraryEntry, ReadingStatus } from '../types/reader'
import { CoverThumb } from './CoverThumb'
import { resolveEffectiveStatus, StatusMenuButton } from './ReadingStatusControl'

interface LibraryViewProps {
  t: TranslationStrings
  language: Language
  roots: string[]
  currentDir: string
  entries: LibraryEntry[]
  loading: boolean
  errors: string[]
  hasActiveChapter: boolean
  onAddRoot: () => void
  onRemoveRoot: (rootPath: string) => void
  onNavigateDir: (dirPath: string) => void
  onRefresh: () => void
  onOpenPath: (path: string) => void
  onChangeReadingStatus: (
    path: string,
    title: string,
    sourceType: string,
    status: ReadingStatus,
  ) => void
  onPdfCoverSaved: (coverTarget: string, coverUrl: string) => void
  onBack: () => void
}

type LibraryFilter = 'all' | 'comics' | 'series' | 'bookmarked' | ReadingStatus

function baseName(p: string): string {
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/)
  return parts[parts.length - 1] || p
}

function normalizeCmp(p: string): string {
  return p.replace(/[\\/]+$/, '').toLowerCase()
}

function buildBreadcrumbs(
  currentDir: string,
  roots: string[],
): Array<{ label: string; path: string }> {
  if (!currentDir) return []
  const normCur = normalizeCmp(currentDir)
  const owner =
    roots.find((r) => {
      const nr = normalizeCmp(r)
      return normCur === nr || normCur.startsWith(`${nr}\\`) || normCur.startsWith(`${nr}/`)
    }) ?? ''

  if (!owner) {
    return [{ label: baseName(currentDir), path: currentDir }]
  }

  const ownerClean = owner.replace(/[\\/]+$/, '')
  const curClean = currentDir.replace(/[\\/]+$/, '')
  const crumbs: Array<{ label: string; path: string }> = [
    { label: baseName(ownerClean), path: ownerClean },
  ]
  const rel = curClean.slice(ownerClean.length).replace(/^[\\/]+/, '')
  if (!rel) return crumbs

  const sep = curClean.includes('\\') ? '\\' : '/'
  let acc = ownerClean
  for (const seg of rel.split(/[\\/]+/).filter(Boolean)) {
    acc = `${acc}${sep}${seg}`
    crumbs.push({ label: seg, path: acc })
  }
  return crumbs
}

function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  t,
  language,
  roots,
  currentDir,
  entries,
  loading,
  errors,
  hasActiveChapter,
  onAddRoot,
  onRemoveRoot,
  onNavigateDir,
  onRefresh,
  onOpenPath,
  onChangeReadingStatus,
  onPdfCoverSaved,
  onBack,
}) => {
  const isRTL = language === 'fa'
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<LibraryFilter>('all')
  const [sortDesc, setSortDesc] = useState(false)

  const pdfCovers = usePdfLibraryCovers(entries, true, onPdfCoverSaved)
  const breadcrumbs = useMemo(
    () => buildBreadcrumbs(currentDir, roots),
    [currentDir, roots],
  )

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase()
    const base = entries.filter((item) => {
      if (q && !item.title.toLowerCase().includes(q) && !item.path.toLowerCase().includes(q)) {
        return false
      }
      if (filter === 'comics') return item.kind !== 'series'
      if (filter === 'series') return item.kind === 'series'
      if (filter === 'bookmarked') return Boolean(item.bookmarked)
      if (
        filter === 'unread' ||
        filter === 'reading' ||
        filter === 'completed' ||
        filter === 'plan' ||
        filter === 'dropped'
      ) {
        return resolveEffectiveStatus(item) === filter
      }
      return true
    })
    return sortDesc ? [...base].reverse() : base
  }, [entries, query, filter, sortDesc])

  const hasActiveFilters = Boolean(query.trim()) || filter !== 'all'
  const BackIcon = isRTL ? ArrowRight : ArrowLeft
  const CrumbChevron = isRTL ? ChevronLeft : ChevronRight

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
      <div
        aria-hidden="true"
        className="mr-ambient-aura pointer-events-none absolute inset-0"
      />

      {/* Top Sticky Controls */}
      <div className="relative z-10 flex flex-col gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-95)] px-3 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              title={hasActiveChapter ? t.library.backHome : t.library.backHome}
              aria-label={t.library.backHome}
              className="ui-transition flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95"
            >
              <BackIcon className="h-4 w-4" />
            </button>

            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-active)] text-[var(--accent-primary)]">
              <LibraryBig className="h-4 w-4" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm font-bold text-[var(--text-primary)] sm:text-base">
                  {t.library.title}
                </h1>
                {entries.length > 0 && (
                  <span className="tabular-mono rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                    {filteredEntries.length}
                  </span>
                )}
              </div>
              <p className="hidden truncate text-[11px] text-[var(--text-muted)] sm:block">
                {t.library.subtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {roots.length > 0 && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                title={t.library.refresh}
                aria-label={t.library.refresh}
                className="ui-transition flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{t.library.refresh}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onAddRoot}
              className="ui-transition flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 text-xs font-semibold text-white shadow-sm hover:bg-[var(--accent-primary-hover)] active:scale-95"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>{t.library.addFolder}</span>
            </button>
          </div>
        </div>

        {/* Root Chips */}
        {roots.length > 0 && (
          <div className="scrollbar-thin flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => onNavigateDir('')}
              className={`ui-transition shrink-0 rounded-lg border px-2.5 py-1 text-xs font-medium active:scale-95 ${
                !currentDir
                  ? 'border-[var(--accent-primary-40)] bg-[var(--bg-active)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {t.library.allFolders}
            </button>

            {roots.map((root) => {
              const isRootSelected =
                Boolean(currentDir) &&
                (normalizeCmp(currentDir) === normalizeCmp(root) ||
                  normalizeCmp(currentDir).startsWith(`${normalizeCmp(root)}\\`) ||
                  normalizeCmp(currentDir).startsWith(`${normalizeCmp(root)}/`))
              return (
                <div
                  key={root}
                  title={root}
                  className={`flex shrink-0 items-center overflow-hidden rounded-lg border text-xs font-medium ${
                    isRootSelected
                      ? 'border-[var(--accent-primary-40)] bg-[var(--bg-active)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onNavigateDir(root)}
                    className="flex h-7 items-center gap-1.5 px-2.5 hover:text-[var(--text-primary)]"
                  >
                    <Folder className="h-3.5 w-3.5 shrink-0" />
                    <span className="max-w-[140px] truncate">{baseName(root)}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveRoot(root)}
                    title={t.library.removeFolder}
                    aria-label={t.library.removeFolder}
                    className="ui-transition flex h-7 w-6 items-center justify-center opacity-60 hover:bg-rose-500/15 hover:text-rose-400 hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              )
            })}
          </div>
        )}

        {/* Breadcrumbs & Open Series Action */}
        {currentDir && breadcrumbs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  if (breadcrumbs.length <= 1) {
                    onNavigateDir('')
                  } else {
                    onNavigateDir(breadcrumbs[breadcrumbs.length - 2].path)
                  }
                }}
                title={t.library.backUp}
                className="ui-transition rounded-md px-1.5 py-0.5 font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                {t.library.backUp}
              </button>
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={crumb.path}>
                  <CrumbChevron className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  <button
                    type="button"
                    onClick={() => onNavigateDir(crumb.path)}
                    className={`max-w-[160px] truncate rounded-md px-1.5 py-0.5 ${
                      idx === breadcrumbs.length - 1
                        ? 'font-semibold text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {crumb.label}
                  </button>
                </React.Fragment>
              ))}
            </div>

            {entries.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenPath(currentDir)}
                className="ui-transition inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--accent-primary-hover)] active:scale-95"
              >
                <Play className="h-3 w-3" fill="currentColor" />
                <span>{t.library.openSeries}</span>
              </button>
            )}
          </div>
        )}

        {/* Search, Filter & Sort Toolbar */}
        {roots.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative min-w-[170px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 ltr:left-2.5 rtl:right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.library.searchPlaceholder}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] py-1.5 ltr:pr-7 ltr:pl-8 rtl:pr-8 rtl:pl-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute top-1/2 ltr:right-1.5 rtl:left-1.5 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['all', t.library.filterAll],
                  ['comics', t.library.filterComics],
                  ['series', t.library.filterSeries],
                  ['unread', t.status.unread],
                  ['reading', t.status.reading],
                  ['completed', t.status.completed],
                  ['plan', t.status.plan],
                  ['dropped', t.status.dropped],
                  ['bookmarked', t.library.filterBookmarked],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`ui-transition rounded-lg px-2.5 py-1 text-[11px] font-medium active:scale-95 ${
                    filter === key
                      ? 'bg-[var(--bg-active)] text-[var(--accent-primary)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setSortDesc((v) => !v)}
                title={sortDesc ? t.library.sortDesc : t.library.sortAsc}
                className="ui-transition inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] active:scale-95"
              >
                <ArrowUpDown className="h-3 w-3" />
                <span>{sortDesc ? t.library.sortDesc : t.library.sortAsc}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Content */}
      <div
        className="scrollbar-thin relative z-10 flex-1 overflow-y-auto overflow-x-hidden overscroll-x-none p-3 pb-[calc(2rem+var(--koma-safe-bottom))] sm:p-5"
        style={{ touchAction: 'pan-y' }}
      >
        {errors.length > 0 && (
          <div className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
            {errors.join(' · ')}
          </div>
        )}

        {roots.length === 0 ? (
          <div className="mx-auto my-10 flex max-w-md flex-col items-center rounded-2xl border border-[var(--glass-border)] bg-[var(--bg-glass-card)] p-6 text-center shadow-lg">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--bg-active)] text-[var(--accent-primary)]">
              <LibraryBig className="h-7 w-7" />
            </div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {t.library.emptyTitle}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
              {t.library.emptyDesc}
            </p>
            <button
              type="button"
              onClick={onAddRoot}
              className="ui-transition mt-5 inline-flex items-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[var(--accent-primary-hover)] active:scale-95"
            >
              <FolderPlus className="h-4 w-4" />
              <span>{t.library.addFolder}</span>
            </button>
          </div>
        ) : loading && entries.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-16 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--accent-primary)]" />
            <span>{t.fileManager.loadingFolder}</span>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="mx-auto my-10 flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-dashed border-[var(--border-hairline)] p-6 text-center">
            <FolderOpen className="h-8 w-8 text-[var(--text-muted)] opacity-60" />
            <p className="text-xs text-[var(--text-muted)]">
              {hasActiveFilters ? t.library.noMatches : t.library.emptyDir}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  setFilter('all')
                }}
                className="ui-transition rounded-lg bg-[var(--bg-active)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary)] hover:opacity-90"
              >
                {t.library.clearFilters}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 min-[480px]:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-4">
            {filteredEntries.map((item) => {
              const isSeries = item.kind === 'series'
              const itemStatus = resolveEffectiveStatus(item)
              const isCompleted = itemStatus === 'completed'
              const effectiveCover =
                item.coverUrl || (item.pdfId ? pdfCovers[item.pdfId] : undefined)
              const pct =
                item.totalPages && item.totalPages > 0
                  ? Math.min(
                      100,
                      Math.max(
                        (item.lastPage ?? 0) > 0 ? 3 : 0,
                        Math.round((((item.lastPage ?? 0) + 1) / item.totalPages) * 100),
                      ),
                    )
                  : 0
              const badgeLabel = isSeries
                ? t.library.seriesBadge
                : item.extension
                  ? item.extension.replace(/^\./, '').toUpperCase()
                  : 'DIR'
              const sizeStr = !isSeries ? formatSize(item.sizeBytes) : ''

              return (
                <div
                  key={item.path}
                  role="button"
                  tabIndex={0}
                  title={item.path}
                  onClick={() => {
                    if (isSeries) {
                      onNavigateDir(item.path)
                    } else {
                      onOpenPath(item.path)
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      if (isSeries) {
                        onNavigateDir(item.path)
                      } else {
                        onOpenPath(item.path)
                      }
                    }
                  }}
                  className="glass-card group ui-transition relative flex cursor-pointer flex-col rounded-xl border border-[var(--glass-border)] text-start hover:-translate-y-1 hover:border-[var(--accent-primary-50)] hover:shadow-lg active:scale-[0.98]"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden rounded-t-xl bg-[var(--bg-canvas)]">
                    <CoverThumb
                      coverUrl={effectiveCover}
                      title={item.title}
                      className="h-full w-full rounded-none border-0 shadow-none transition-transform duration-300 group-hover:scale-[1.03]"
                      iconSize="h-8 w-8"
                    />

                    <span
                      dir="ltr"
                      className={`tabular-mono pointer-events-none absolute top-1.5 ltr:left-1.5 rtl:right-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white backdrop-blur-xs ${
                        isSeries ? 'bg-indigo-600/85' : 'bg-black/65'
                      }`}
                    >
                      {isSeries && <Folder className="h-2.5 w-2.5" />}
                      <span>{badgeLabel}</span>
                    </span>

                    {!isSeries && item.totalPages && item.totalPages > 0 && (item.lastPage ?? 0) > 0 && (
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-black/45">
                        <div
                          className={`h-full ${isCompleted ? 'bg-emerald-400' : 'bg-[var(--accent-primary)]'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>

                  <div className="absolute top-1.5 ltr:right-1.5 rtl:left-1.5 z-20 flex items-center gap-1">
                    {item.bookmarked && (
                      <span className="pointer-events-none flex h-6 w-6 items-center justify-center rounded-md bg-black/60 text-amber-400 backdrop-blur-xs">
                        <Bookmark className="h-3 w-3" fill="currentColor" />
                      </span>
                    )}
                    <StatusMenuButton
                      status={itemStatus}
                      t={t}
                      overlay
                      iconOnlyOnUnread
                      onChange={(nextStatus) =>
                        onChangeReadingStatus(
                          item.path,
                          item.title,
                          isSeries ? 'folder' : item.kind,
                          nextStatus,
                        )
                      }
                    />
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-1 p-2.5">
                    <span className="line-clamp-2 text-xs font-semibold leading-snug text-[var(--text-primary)]">
                      {item.title}
                    </span>

                    <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)]">
                      {isSeries ? (
                        <span className="font-medium text-[var(--accent-primary)]">
                          {interpolate(t.library.itemsCount, { count: item.itemCount ?? 0 })}
                        </span>
                      ) : item.totalPages && item.totalPages > 0 ? (
                        <span
                          dir="ltr"
                          className={`tabular-mono font-semibold ${
                            isCompleted ? 'text-emerald-400' : 'text-[var(--accent-primary)]'
                          }`}
                        >
                          {Math.min(item.totalPages, (item.lastPage ?? 0) + 1)}/{item.totalPages}
                        </span>
                      ) : (
                        <span>&nbsp;</span>
                      )}
                      {sizeStr && (
                        <span dir="ltr" className="tabular-mono truncate">
                          {sizeStr}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
