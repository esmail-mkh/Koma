import { useEffect, useRef } from 'react'
import { api } from '../api/wailsBridge'
import { ChapterContent, ChapterSummary } from '../types/reader'

const MAX_DECODED_CACHE = 72

export function useImagePreloader(
  activeChapter: ChapterContent | null,
  currentPage: number,
  chapters: ChapterSummary[],
) {
  const preloadedRef = useRef<Map<string, HTMLImageElement>>(new Map())

  useEffect(() => {
    if (!activeChapter || activeChapter.pages.length === 0) return

    const chapterId = activeChapter.chapter.id
    const pages = activeChapter.pages

    // Tell Go backend to prefetch compressed/disk pages into its fast memory cache
    api.prefetchPages(chapterId, currentPage, 6)

    // Prefetch next open chapter if one exists
    const currentIdx = chapters.findIndex((c) => c.id === chapterId)
    if (currentIdx >= 0 && currentIdx + 1 < chapters.length) {
      api.prefetchChapter(chapters[currentIdx + 1].id)
    }

    // Build target indices: next 6 pages first, then previous 2 pages
    const indices: number[] = []
    for (let i = 1; i <= 6; i++) {
      if (currentPage + i < pages.length) indices.push(currentPage + i)
    }
    for (let i = 1; i <= 2; i++) {
      if (currentPage - i >= 0) indices.push(currentPage - i)
    }

    let cancelled = false

    for (const idx of indices) {
      const page = pages[idx]
      if (!page?.url || preloadedRef.current.has(page.url)) continue

      const img = new Image()
      img.decoding = 'async'
      img.src = page.url

      // Maintain bounded LRU cache of Image handles so browser keeps decoded bitmaps warm
      if (preloadedRef.current.size >= MAX_DECODED_CACHE) {
        const oldestKey = preloadedRef.current.keys().next().value
        if (oldestKey) preloadedRef.current.delete(oldestKey)
      }
      preloadedRef.current.set(page.url, img)

      if (typeof img.decode === 'function') {
        img.decode().catch(() => {
          if (cancelled) return
        })
      }
    }

    return () => {
      cancelled = true
    }
  }, [activeChapter, currentPage, chapters])
}
