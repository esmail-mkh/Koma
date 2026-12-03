import { useEffect, useState } from 'react'
import { api } from '../api/wailsBridge'
import { pdfEngine } from '../pdf/pdfEngine'
import { LibraryEntry } from '../types/reader'

/**
 * Sequentially renders page-1 poster thumbnails for uncached PDF library entries
 * via PDF.js chunk streaming and persists them into Koma's cover cache.
 */
export function usePdfLibraryCovers(
  entries: LibraryEntry[],
  enabled: boolean,
  onSaved?: (coverTarget: string, coverUrl: string) => void,
): Record<string, string> {
  const [renderedMap, setRenderedMap] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!enabled || entries.length === 0) return
    const pending = entries.filter(
      (e) =>
        e.needsPdfCover &&
        e.pdfId &&
        e.coverTarget &&
        (e.sizeBytes ?? 0) > 0 &&
        !renderedMap[e.pdfId],
    )
    if (pending.length === 0) return

    let cancelled = false

    const run = async () => {
      for (const item of pending) {
        if (cancelled) return
        const pdfId = item.pdfId!
        const coverTarget = item.coverTarget!
        const tempChapterId = `libpdf-${pdfId}`
        try {
          const b64 = await pdfEngine.renderCoverBase64(
            tempChapterId,
            item.sizeBytes || 0,
          )
          pdfEngine.closeChapter(tempChapterId)
          if (cancelled || !b64) continue
          await api.saveChapterCover(coverTarget, b64).catch(() => {})
          if (cancelled) continue
          const dataUrl = `data:image/jpeg;base64,${b64}`
          setRenderedMap((prev) =>
            prev[pdfId] ? prev : { ...prev, [pdfId]: dataUrl },
          )
          onSaved?.(coverTarget, `/manga-media/cover/${pdfId}.jpg`)
        } catch {
          pdfEngine.closeChapter(tempChapterId)
        }
      }
    }

    void run()
    return () => {
      cancelled = true
    }
  }, [entries, enabled, onSaved, renderedMap])

  return renderedMap
}
