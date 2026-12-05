import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  FileArchive,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '../api/wailsBridge'
import { useAnimatedMount } from '../hooks/useAnimatedMount'
import { interpolate, TranslationStrings } from '../i18n'
import {
  AndroidImportProgress,
  AndroidLibraryEntry,
  AndroidLibraryRoot,
  HistoryEntry,
  Language,
  ReadingStatus,
} from '../types/reader'
import { CoverThumb } from './CoverThumb'
import {
  getStatusLabel,
  READING_STATUS_ORDER,
  resolveEffectiveStatus,
  StatusMenuButton,
  StatusPill,
} from './ReadingStatusControl'

export interface SafImportOrigin {
  treeUri: string
  docId: string
  name: string
  isDir: boolean
}

type AndroidLibraryFilter = 'all' | 'bookmarked' | ReadingStatus

interface AndroidLibraryModalProps {
  t: TranslationStrings
  language: Language
  isOpen: boolean
  history: HistoryEntry[]
  onOpenImportedPath: (path: string, origin?: SafImportOrigin) => void
  onChangeReadingStatus: (
    path: string,
    title: string,
    sourceType: string,
    status: ReadingStatus,
  ) => void
  onError: (msg: string) => void
  onClose: () => void
}

function findHistoryMatch(
  entry: AndroidLibraryEntry,
  history: HistoryEntry[],
  selectedRoot: AndroidLibraryRoot | null,
): HistoryEntry | undefined {
  const stemName = entry.name.replace(/\.[^.]+$/, '').toLowerCase()
  return (
    history.find(
      (h) =>
        selectedRoot &&
        h.safTreeUri === selectedRoot.uri &&
        h.safDocId === entry.docId,
    ) ??
    history.find(
      (h) =>
        h.safName === entry.name ||
        h.title.toLowerCase() === stemName ||
        h.title.toLowerCase() === entry.name.toLowerCase(),
    )
  )
}

interface Crumb {
  docId: string
  name: string
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export const AndroidLibraryModal: React.FC<AndroidLibraryModalProps> = ({
  t,
  language,
  isOpen,
  history,
  onOpenImportedPath,
  onChangeReadingStatus,
  onError,
  onClose,
}) => {
  const isRTL = language === 'fa'
  const { shouldRender, isEntered } = useAnimatedMount(isOpen, 220)

  const [roots, setRoots] = useState<AndroidLibraryRoot[]>([])
  const [selectedRoot, setSelectedRoot] = useState<AndroidLibraryRoot | null>(null)
  const [breadcrumbs, setBreadcrumbs] = useState<Crumb[]>([])
  const [entries, setEntries] = useState<AndroidLibraryEntry[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<AndroidLibraryFilter>('all')
  const [loadingFolder, setLoadingFolder] = useState(false)
  const [importing, setImporting] = useState<AndroidImportProgress | null>(null)

  const listRequestIdRef = useRef<string>('')
  const importRequestIdRef = useRef<string>('')
  const importOriginRef = useRef<SafImportOrigin | undefined>(undefined)

  const currentFolder = breadcrumbs[breadcrumbs.length - 1] ?? null

  const loadFolder = useCallback((root: AndroidLibraryRoot, docId: string) => {
    const reqId = `list-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    listRequestIdRef.current = reqId
    setLoadingFolder(true)
    setSearchQuery('')
    api.android.listLibraryEntries(reqId, root.uri, docId)
  }, [])

  const selectRoot = useCallback(
    (root: AndroidLibraryRoot | null) => {
      setSelectedRoot(root)
      setEntries([])
      if (!root) {
        setBreadcrumbs([])
        setLoadingFolder(false)
        return
      }
      setBreadcrumbs([{ docId: root.docId || '', name: root.name }])
      loadFolder(root, root.docId || '')
    },
    [loadFolder],
  )

  useEffect(() => {
    if (!isOpen) return

    const saved = api.android.getLibraryRoots()
    setRoots(saved)
    if (saved.length > 0) {
      setSelectedRoot((prev) => {
        const keep = prev ? saved.find((r) => r.uri === prev.uri) : undefined
        const target = keep ?? saved[0]
        setBreadcrumbs([{ docId: target.docId || '', name: target.name }])
        loadFolder(target, target.docId || '')
        return target
      })
    } else {
      setSelectedRoot(null)
      setBreadcrumbs([])
      setEntries([])
    }
  }, [isOpen, loadFolder])

  useEffect(() => {
    if (!isOpen) return

    const unsubRoots = api.android.onLibraryRoots((nextRoots) => {
      setRoots(nextRoots)
      setSelectedRoot((prev) => {
        if (prev && nextRoots.some((r) => r.uri === prev.uri)) return prev
        const first = nextRoots[0] ?? null
        if (first) {
          setBreadcrumbs([{ docId: first.docId || '', name: first.name }])
          loadFolder(first, first.docId || '')
        } else {
          setBreadcrumbs([])
          setEntries([])
        }
        return first
      })
    })

    const unsubAdded = api.android.onLibraryRootAdded((addedRoot) => {
      selectRoot(addedRoot)
    })

    const unsubEntries = api.android.onLibraryEntries((payload) => {
      if (payload.requestId !== listRequestIdRef.current) return
      setLoadingFolder(false)
      if (payload.error) {
        onError(payload.error)
        setEntries([])
        return
      }
      setEntries(Array.isArray(payload.entries) ? payload.entries : [])
    })

    const unsubProgress = api.android.onImportProgress((progress) => {
      if (progress.requestId !== importRequestIdRef.current) return
      setImporting(progress)
    })

    const unsubDone = api.android.onLibraryImportDone((payload) => {
      if (payload.requestId !== importRequestIdRef.current) return
      setImporting(null)
      importRequestIdRef.current = ''
      if (payload.cancelled) return
      if (payload.error) {
        onError(payload.error)
        return
      }
      if (payload.path) {
        const origin = importOriginRef.current
        importOriginRef.current = undefined
        onClose()
        onOpenImportedPath(payload.path, origin)
      }
    })

    const unsubErr = api.android.onLibraryError((msg) => {
      setLoadingFolder(false)
      setImporting(null)
      onError(msg)
    })

    return () => {
      unsubRoots()
      unsubAdded()
      unsubEntries()
      unsubProgress()
      unsubDone()
      unsubErr()
    }
  }, [isOpen, loadFolder, onClose, onError, onOpenImportedPath, selectRoot])

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return entries
      .map((entry) => {
        const histMatch = findHistoryMatch(entry, history, selectedRoot)
        const status: ReadingStatus | null = histMatch
          ? resolveEffectiveStatus(histMatch)
          : entry.isDir
            ? null
            : 'unread'
        return { entry, histMatch, status }
      })
      .filter(({ entry, histMatch, status }) => {
        if (q && !entry.name.toLowerCase().includes(q)) return false
        if (statusFilter === 'bookmarked' && !histMatch?.bookmarked) return false
        if (
          statusFilter !== 'all' &&
          statusFilter !== 'bookmarked' &&
          status !== statusFilter
        ) {
          return false
        }
        return true
      })
  }, [entries, history, selectedRoot, searchQuery, statusFilter])

  const startImport = (docId: string, name: string, isDir: boolean) => {
    if (!selectedRoot) return
    const reqId = `imp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    importRequestIdRef.current = reqId
    importOriginRef.current = {
      treeUri: selectedRoot.uri,
      docId,
      name,
      isDir,
    }
    setImporting({
      requestId: reqId,
      copiedBytes: 0,
      totalBytes: 0,
      filesCopied: 0,
      totalFiles: 1,
      label: name,
    })
    api.android.importLibraryEntry(reqId, selectedRoot.uri, docId, name, isDir)
  }

  const handleOpenFolderHere = () => {
    if (!selectedRoot || !currentFolder) return
    startImport(currentFolder.docId, currentFolder.name, true)
  }

  const handleGoUp = () => {
    if (!selectedRoot || breadcrumbs.length <= 1) return
    const next = breadcrumbs.slice(0, -1)
    setBreadcrumbs(next)
    loadFolder(selectedRoot, next[next.length - 1].docId)
  }

  if (!shouldRender) return null

  const pct =
    importing && importing.totalBytes > 0
      ? Math.min(100, Math.round((importing.copiedBytes / importing.totalBytes) * 100))
      : null

  return (
    <div
      aria-hidden={!isOpen}
      className={`fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4 ${
        isEntered ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      <div
        onClick={() => {
          if (!importing) onClose()
        }}
        className={`fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity duration-200 ease-out ${
          isEntered ? 'opacity-100' : 'opacity-0'
        }`}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="android-library-title"
        className={`glass-panel relative z-10 flex h-[88vh] h-[calc(var(--koma-vh)*0.88)] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[var(--glass-border)] pb-[var(--koma-safe-bottom)] shadow-2xl transition-[transform,translate,scale,opacity] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] sm:h-[80vh] sm:h-[calc(var(--koma-vh)*0.8)] sm:rounded-2xl ${
          isEntered
            ? 'translate-y-0 scale-100 opacity-100'
            : 'translate-y-6 scale-[0.98] opacity-0'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
              <FolderOpen className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="android-library-title"
                className="truncate text-sm font-bold text-[var(--text-primary)]"
              >
                {t.fileManager.title}
              </h2>
              <p className="truncate text-[11px] text-[var(--text-muted)]">
                {t.fileManager.description}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (importing) {
                api.android.cancelImport()
                setImporting(null)
              } else {
                onClose()
              }
            }}
            title={t.fileManager.close}
            aria-label={t.fileManager.close}
            className="ui-transition flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-90"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Saved Library Root Chips + Add Root */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-2.5">
          {roots.map((root) => {
            const active = selectedRoot?.uri === root.uri
            return (
              <div
                key={root.uri}
                className={`flex items-center overflow-hidden rounded-lg border text-xs font-medium ${
                  active
                    ? 'border-[var(--accent-primary-40)] bg-[var(--bg-active)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => selectRoot(root)}
                  className="flex h-8 items-center gap-1.5 px-2.5"
                >
                  <Folder className="h-3.5 w-3.5 shrink-0" />
                  <span className="max-w-[140px] truncate">{root.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => api.android.removeLibraryRoot(root.uri)}
                  title={t.fileManager.removeFolder}
                  aria-label={t.fileManager.removeFolder}
                  className="ui-transition flex h-8 w-7 items-center justify-center opacity-60 hover:bg-rose-500/15 hover:text-rose-400 hover:opacity-100"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )
          })}

          <button
            type="button"
            onClick={() => api.android.addLibraryRoot()}
            className="ui-transition inline-flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-[var(--border-strong)] px-2.5 text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-active)] active:scale-95"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>{t.fileManager.addFolder}</span>
          </button>
        </div>

        {/* Navigation Breadcrumbs + Filter */}
        {selectedRoot && (
          <div className="space-y-2 border-b border-[var(--border-hairline)] px-4 py-2.5">
            <div className="flex items-center gap-2">
              {breadcrumbs.length > 1 && (
                <button
                  type="button"
                  onClick={handleGoUp}
                  className="ui-transition inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-95"
                >
                  {isRTL ? (
                    <ChevronRight className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronLeft className="h-3.5 w-3.5" />
                  )}
                  <span>{t.fileManager.upFolder}</span>
                </button>
              )}

              <div className="scrollbar-thin flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-xs text-[var(--text-muted)]">
                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1
                  return (
                    <React.Fragment key={`${crumb.docId}-${idx}`}>
                      {idx > 0 && <span className="opacity-40">/</span>}
                      <button
                        type="button"
                        disabled={isLast}
                        onClick={() => {
                          const next = breadcrumbs.slice(0, idx + 1)
                          setBreadcrumbs(next)
                          loadFolder(selectedRoot, crumb.docId)
                        }}
                        className={`shrink-0 truncate rounded px-1.5 py-0.5 ${
                          isLast
                            ? 'font-semibold text-[var(--text-primary)]'
                            : 'hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  )
                })}
              </div>

              <span className="tabular-mono shrink-0 text-[11px] text-[var(--text-muted)]">
                {interpolate(t.fileManager.itemsCount, { count: filteredEntries.length })}
              </span>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 ltr:left-3 rtl:right-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.fileManager.searchPlaceholder}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] py-2 ltr:pr-8 ltr:pl-9 rtl:pr-9 rtl:pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute top-1/2 ltr:right-2 rtl:left-2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1">
              {(
                ['all', 'bookmarked', ...READING_STATUS_ORDER] as AndroidLibraryFilter[]
              ).map((f) => {
                const label =
                  f === 'all'
                    ? t.library.filterAll
                    : f === 'bookmarked'
                      ? t.library.filterBookmarked
                      : getStatusLabel(f, t)
                const active = statusFilter === f
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setStatusFilter(f)}
                    className={`ui-transition rounded-lg px-2 py-1 text-[11px] font-medium ${
                      active
                        ? 'bg-[var(--bg-active)] text-[var(--accent-primary)] font-semibold'
                        : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Body */}
        <div className="scrollbar-thin relative flex-1 overflow-y-auto p-3">
          {importing ? (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-[var(--accent-primary)]" />
              <div className="w-full max-w-xs space-y-2">
                <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                  {interpolate(t.fileManager.importingLabel, { label: importing.label })}
                </p>
                {pct !== null && (
                  <div className="space-y-1">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-hover)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-150"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p dir="ltr" className="tabular-mono text-[11px] text-[var(--text-muted)]">
                      {pct}% ({formatBytes(importing.copiedBytes)} / {formatBytes(importing.totalBytes)})
                    </p>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  api.android.cancelImport()
                  setImporting(null)
                }}
                className="ui-transition rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-95"
              >
                {t.fileManager.cancel}
              </button>
            </div>
          ) : roots.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-subtle)] text-[var(--accent-primary)]">
                <FolderPlus className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {t.fileManager.noFolders}
              </p>
              <p className="max-w-xs text-xs leading-relaxed text-[var(--text-muted)]">
                {t.fileManager.noFoldersHint}
              </p>
              <button
                type="button"
                onClick={() => api.android.addLibraryRoot()}
                className="ui-transition mt-1 inline-flex items-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[var(--accent-primary-hover)] active:scale-95"
              >
                <FolderPlus className="h-4 w-4" />
                <span>{t.fileManager.addFolder}</span>
              </button>
            </div>
          ) : loadingFolder ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-[var(--text-muted)]">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--accent-primary)]" />
              <span className="text-xs">{t.fileManager.loadingFolder}</span>
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="flex h-full items-center justify-center px-4 text-center text-xs text-[var(--text-muted)]">
              {entries.length === 0 ? t.fileManager.emptyFolder : t.sidebar.noMatches}
            </div>
          ) : (
            <div className="space-y-1">
              {filteredEntries.map(({ entry, histMatch, status }) => {
                const isArchive = !entry.isDir && /(CBZ|ZIP|CBR|RAR|CB7|7Z)/i.test(entry.ext)
                const isPdf = !entry.isDir && /^PDF$/i.test(entry.ext)
                const sizeStr = !entry.isDir ? formatBytes(entry.sizeBytes) : ''
                const histPct =
                  histMatch && histMatch.totalPages > 0
                    ? Math.min(
                        100,
                        Math.round(((histMatch.lastPage + 1) / histMatch.totalPages) * 100),
                      )
                    : 0
                const openEntry = () => {
                  if (entry.isDir && selectedRoot) {
                    setBreadcrumbs((prev) => [...prev, { docId: entry.docId, name: entry.name }])
                    loadFolder(selectedRoot, entry.docId)
                  } else {
                    startImport(entry.docId, entry.name, false)
                  }
                }

                return (
                  <div
                    key={entry.docId}
                    role="button"
                    tabIndex={0}
                    onClick={openEntry}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        openEntry()
                      }
                    }}
                    className="ui-transition relative flex min-h-[54px] w-full cursor-pointer items-center gap-3 rounded-xl border border-transparent px-3 py-2 text-start hover:border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] active:scale-[0.99]"
                  >
                    {histMatch?.coverUrl ? (
                      <CoverThumb
                        coverUrl={histMatch.coverUrl}
                        title={entry.name}
                        className="h-12 w-9"
                        iconSize="h-4 w-4"
                      />
                    ) : (
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                          entry.isDir
                            ? 'bg-indigo-500/12 text-indigo-400'
                            : isPdf
                              ? 'bg-emerald-500/12 text-emerald-400'
                              : isArchive
                                ? 'bg-amber-500/12 text-amber-400'
                                : 'bg-sky-500/12 text-sky-400'
                        }`}
                      >
                        {entry.isDir ? (
                          <Folder className="h-4 w-4" />
                        ) : isPdf ? (
                          <FileText className="h-4 w-4" />
                        ) : isArchive ? (
                          <FileArchive className="h-4 w-4" />
                        ) : (
                          <ImageIcon className="h-4 w-4" />
                        )}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                        {entry.name}
                      </p>
                      {(entry.ext || sizeStr || histMatch) && (
                        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                          {entry.ext && <span className="tabular-mono">{entry.ext}</span>}
                          {entry.ext && sizeStr && <span className="opacity-40">•</span>}
                          {sizeStr && <span className="tabular-mono" dir="ltr">{sizeStr}</span>}
                          {status && status !== 'unread' && (
                            <StatusPill status={status} t={t} compact />
                          )}
                          {histMatch && histMatch.totalPages > 0 && status !== 'completed' && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-[var(--bg-active)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
                              <span dir="ltr" className="tabular-mono">
                                {Math.min(histMatch.totalPages, histMatch.lastPage + 1)}/{histMatch.totalPages}
                              </span>
                            </span>
                          )}
                          {histMatch?.bookmarked && (
                            <Bookmark className="h-3 w-3 text-amber-400" fill="currentColor" />
                          )}
                        </p>
                      )}
                    </div>

                    {histMatch && status && (
                      <StatusMenuButton
                        status={status}
                        t={t}
                        iconOnlyOnUnread
                        onChange={(nextStatus) =>
                          onChangeReadingStatus(
                            histMatch.path,
                            histMatch.title || entry.name,
                            histMatch.sourceType,
                            nextStatus,
                          )
                        }
                      />
                    )}

                    {entry.isDir && (
                      isRTL ? (
                        <ChevronLeft className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      )
                    )}

                    {histMatch && histMatch.totalPages > 0 && (
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden rounded-b-xl bg-[var(--bg-hover)]">
                        <div
                          className={`h-full ${status === 'completed' ? 'bg-emerald-400' : 'bg-[var(--accent-primary)]'}`}
                          style={{ width: `${histPct}%` }}
                        />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        {selectedRoot && currentFolder && !importing && entries.length > 0 && (
          <div className="flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] px-4 py-2.5">
            <button
              type="button"
              onClick={handleOpenFolderHere}
              className="ui-transition inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white shadow-sm hover:bg-[var(--accent-primary-hover)] active:scale-95"
            >
              <FolderOpen className="h-4 w-4" />
              <span>{t.fileManager.openFolderHere}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
