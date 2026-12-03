import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'
import PdfJsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs?worker'
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  PDFPageProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PageInfo } from '../types/reader'

const PDF_CHUNK_SIZE = 512 * 1024
const MAX_OPEN_DOCUMENTS = 3
const MAX_RENDERED_PAGES = 28
const MAX_RENDERED_BYTES = 96 * 1024 * 1024
const MAX_THUMBNAILS = 160
const MAX_PAGE_RENDER_WIDTH = 2800
const MAX_TALL_WEBTOON_RENDER_WIDTH = 1440
const MAX_TILES_PER_PAGE = 32
const INITIAL_PROBE_WINDOW = 14
const BACKGROUND_PROBE_BATCH = 12

const IS_MOBILE_UA =
  typeof navigator !== 'undefined' &&
  /android|iphone|ipad|ipod/i.test(navigator.userAgent || '')
const MAX_TILE_HEIGHT = IS_MOBILE_UA ? 4096 : 12288
const MAX_TILE_PIXELS = IS_MOBILE_UA ? 8_000_000 : 24_000_000
const MAX_CONCURRENT_RENDERS = IS_MOBILE_UA ? 2 : 3

// JPEG encoding via libjpeg-turbo is ~8-10x faster than software WebP on multi-megapixel canvases.
function getCanvasImageFormat(): { mime: 'image/jpeg'; quality: number } {
  return { mime: 'image/jpeg', quality: 0.9 }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob)
        } else {
          reject(new Error('Failed to encode rendered PDF page'))
        }
      },
      mime,
      quality,
    )
  })
}

async function fetchPdfChunkFromBackend(
  chapterId: string,
  begin: number,
  end: number,
): Promise<Uint8Array> {
  const length = Math.max(0, end - begin)
  if (length <= 0) return new Uint8Array(0)
  const resp = await fetch(`/manga-media/${encodeURIComponent(chapterId)}/pdf-chunk/${begin}/${length}`)
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} reading PDF chunk`)
  }
  const buf = await resp.arrayBuffer()
  return new Uint8Array(buf)
}

class KomaPDFRangeTransport extends pdfjsLib.PDFDataRangeTransport {
  private readonly fetchRange: (begin: number, end: number) => Promise<Uint8Array>
  private aborted = false

  constructor(
    length: number,
    initialData: Uint8Array | null,
    progressiveDone: boolean,
    fetchRange: (begin: number, end: number) => Promise<Uint8Array>,
  ) {
    super(length, initialData, progressiveDone)
    this.fetchRange = fetchRange
  }

  override requestDataRange(begin: number, end: number): void {
    if (this.aborted) return
    this.fetchRange(begin, end)
      .then((chunk) => {
        if (this.aborted) return
        this.onDataRange(begin, chunk)
      })
      .catch(() => {
        if (this.aborted) return
        this.onDataRange(begin, new Uint8Array(0))
      })
  }

  override abort(): void {
    this.aborted = true
    super.abort()
  }
}

interface PdfDocEntry {
  chapterId: string
  sizeBytes: number
  lastUsed: number
  worker: pdfjsLib.PDFWorker
  loadingTask: PDFDocumentLoadingTask
  docPromise: Promise<PDFDocumentProxy>
  doc: PDFDocumentProxy | null
  closed: boolean
  probeCancel: { cancelled: boolean }
}

interface RenderedEntry {
  key: string
  chapterId: string
  pageIndex: number
  purpose: 'page' | 'thumb'
  url: string
  urls: string[]
  bytes: number
  width: number
  height: number
  leases: number
  lastUsed: number
}

class PdfEngine {
  private docs = new Map<string, PdfDocEntry>()
  private browserFiles = new Map<string, File>()
  private rendered = new Map<string, RenderedEntry>()
  private renderedPageBytes = 0
  private inflightRenders = new Map<string, Promise<RenderedEntry>>()
  private activeRenderCount = 0
  private renderQueue: Array<() => void> = []
  private accessTick = 0

  registerBrowserFile(chapterId: string, file: File): void {
    this.browserFiles.set(chapterId, file)
  }

  private nextTick(): number {
    this.accessTick += 1
    return this.accessTick
  }

  private async readRange(
    chapterId: string,
    begin: number,
    end: number,
  ): Promise<Uint8Array> {
    const localFile = this.browserFiles.get(chapterId)
    if (localFile) {
      const clampedEnd = Math.min(localFile.size, Math.max(begin, end))
      const buf = await localFile.slice(begin, clampedEnd).arrayBuffer()
      return new Uint8Array(buf)
    }
    return fetchPdfChunkFromBackend(chapterId, begin, end)
  }

  private evictOldestDoc(keepChapterId: string): void {
    if (this.docs.size < MAX_OPEN_DOCUMENTS) return
    let oldest: PdfDocEntry | null = null
    for (const entry of this.docs.values()) {
      if (entry.chapterId === keepChapterId) continue
      if (!oldest || entry.lastUsed < oldest.lastUsed) {
        oldest = entry
      }
    }
    if (oldest) {
      this.destroyDocEntry(oldest)
    }
  }

  private destroyDocEntry(entry: PdfDocEntry): void {
    entry.closed = true
    entry.probeCancel.cancelled = true
    this.docs.delete(entry.chapterId)
    if (entry.loadingTask) {
      void entry.loadingTask.destroy().catch(() => {})
    }
    try {
      entry.worker.destroy()
    } catch {
      // ignore
    }
  }

  async getDocument(chapterId: string, sizeBytes: number): Promise<PDFDocumentProxy> {
    const existing = this.docs.get(chapterId)
    if (existing && !existing.closed) {
      existing.lastUsed = this.nextTick()
      return existing.docPromise
    }

    this.evictOldestDoc(chapterId)

    const browserFile = this.browserFiles.get(chapterId)
    const effectiveLength = browserFile ? browserFile.size : sizeBytes
    const worker = pdfjsLib.PDFWorker.fromPort({
      port: new PdfJsWorker(),
    }) as pdfjsLib.PDFWorker
    const probeCancel = { cancelled: false }

    const createTask = async (): Promise<PDFDocumentLoadingTask> => {
      if (effectiveLength > 0) {
        const initialLen = Math.min(effectiveLength, PDF_CHUNK_SIZE)
        const initialData = await this.readRange(chapterId, 0, initialLen)
        if (entry.closed) {
          throw new Error('PDF document closed')
        }
        const progressiveDone = initialLen >= effectiveLength
        const transport = new KomaPDFRangeTransport(
          effectiveLength,
          initialData,
          progressiveDone,
          (b, e) => this.readRange(chapterId, b, e),
        )
        return pdfjsLib.getDocument({
          length: effectiveLength,
          range: transport,
          rangeChunkSize: PDF_CHUNK_SIZE,
          disableAutoFetch: true,
          disableStream: true,
          worker,
          cMapUrl: '/pdfjs/cmaps/',
          cMapPacked: true,
          standardFontDataUrl: '/pdfjs/standard_fonts/',
          verbosity: pdfjsLib.VerbosityLevel.ERRORS,
        })
      }

      return pdfjsLib.getDocument({
        url: `/manga-media/${encodeURIComponent(chapterId)}/pdf`,
        worker,
        cMapUrl: '/pdfjs/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: '/pdfjs/standard_fonts/',
        verbosity: pdfjsLib.VerbosityLevel.ERRORS,
      })
    }

    let createdTask: PDFDocumentLoadingTask | null = null
    const entry: PdfDocEntry = {
      chapterId,
      sizeBytes: effectiveLength,
      lastUsed: this.nextTick(),
      worker,
      loadingTask: null as unknown as PDFDocumentLoadingTask,
      docPromise: null as unknown as Promise<PDFDocumentProxy>,
      doc: null,
      closed: false,
      probeCancel,
    }

    const docPromise = createTask().then(async (task) => {
      createdTask = task
      entry.loadingTask = task
      if (entry.closed) {
        void task.destroy().catch(() => {})
        throw new Error('PDF document closed')
      }
      const doc = await task.promise
      if (entry.closed) {
        void doc.destroy().catch(() => {})
        throw new Error('PDF document closed')
      }
      entry.doc = doc
      return doc
    }).catch((err) => {
      if (createdTask) {
        void createdTask.destroy().catch(() => {})
      }
      try {
        worker.destroy()
      } catch {
        // ignore
      }
      this.docs.delete(chapterId)
      throw err
    })

    entry.docPromise = docPromise
    this.docs.set(chapterId, entry)
    return docPromise
  }

  async openAndProbePages(
    chapterId: string,
    sizeBytes: number,
    existingPages: PageInfo[],
    centerPage: number,
    onDimUpdates?: (updates: Array<{ index: number; width: number; height: number }>) => void,
    onAllDimsReady?: (allDims: Array<{ width: number; height: number }>) => void,
  ): Promise<{ numPages: number; pages: PageInfo[] }> {
    const doc = await this.getDocument(chapterId, sizeBytes)
    const entry = this.docs.get(chapterId)
    const numPages = doc.numPages
    const pages: PageInfo[] = Array.from({ length: numPages }, (_, i) => {
      const existing = existingPages[i]
      return {
        index: i,
        name: existing?.name || `Page ${i + 1}`,
        url: '',
        width: existing?.width || 0,
        height: existing?.height || 0,
        sizeBytes: 0,
      }
    })

    const missingIndices: number[] = []
    for (let i = 0; i < numPages; i++) {
      if (pages[i].width <= 0 || pages[i].height <= 0) {
        missingIndices.push(i)
      }
    }
    if (missingIndices.length === 0) {
      return { numPages, pages }
    }

    const clampedCenter = Math.max(0, Math.min(numPages - 1, centerPage))
    const winStart = Math.max(0, clampedCenter - 2)
    const winEnd = Math.min(numPages, winStart + INITIAL_PROBE_WINDOW)
    const initialBatch: number[] = []
    const remaining: number[] = []

    for (const idx of missingIndices) {
      if (idx >= winStart && idx < winEnd) {
        initialBatch.push(idx)
      } else {
        remaining.push(idx)
      }
    }

    const probeIndex = async (idx: number): Promise<{ index: number; width: number; height: number } | null> => {
      try {
        const page = await doc.getPage(idx + 1)
        const vp = page.getViewport({ scale: 1 })
        const width = Math.max(1, Math.round(vp.width))
        const height = Math.max(1, Math.round(vp.height))
        pages[idx].width = width
        pages[idx].height = height
        return { index: idx, width, height }
      } catch {
        return null
      }
    }

    if (initialBatch.length > 0) {
      await Promise.all(initialBatch.map(probeIndex))
    }

    if (remaining.length > 0 && entry && !entry.closed) {
      const cancelToken = entry.probeCancel
      void (async () => {
        for (let offset = 0; offset < remaining.length; offset += BACKGROUND_PROBE_BATCH) {
          if (cancelToken.cancelled || entry.closed) return
          const slice = remaining.slice(offset, offset + BACKGROUND_PROBE_BATCH)
          const results = await Promise.all(slice.map(probeIndex))
          if (cancelToken.cancelled || entry.closed) return
          const updates = results.filter(
            (item): item is { index: number; width: number; height: number } => item !== null,
          )
          if (updates.length > 0) {
            onDimUpdates?.(updates)
          }
          await new Promise((r) => window.setTimeout(r, 12))
        }
        if (!cancelToken.cancelled && !entry.closed) {
          onAllDimsReady?.(
            pages.map((p) => ({
              width: p.width,
              height: p.height,
            })),
          )
        }
      })()
    } else if (missingIndices.length > 0) {
      onAllDimsReady?.(
        pages.map((p) => ({
          width: p.width,
          height: p.height,
        })),
      )
    }

    return { numPages, pages }
  }

  private runWithRenderSlot<T>(
    fn: () => Promise<T>,
    priority: 'high' | 'low' = 'high',
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        this.activeRenderCount += 1
        fn()
          .then(resolve, reject)
          .finally(() => {
            this.activeRenderCount = Math.max(0, this.activeRenderCount - 1)
            const next = this.renderQueue.shift()
            if (next) next()
          })
      }
      if (this.activeRenderCount < MAX_CONCURRENT_RENDERS) {
        start()
      } else if (priority === 'high') {
        this.renderQueue.unshift(start)
      } else {
        this.renderQueue.push(start)
      }
    })
  }

  private quantizeWidth(targetWidthPx: number, purpose: 'page' | 'thumb'): number {
    if (purpose === 'thumb') {
      return 160
    }
    const clamped = Math.max(320, Math.min(MAX_PAGE_RENDER_WIDTH, Math.round(targetWidthPx)))
    return Math.ceil(clamped / 120) * 120
  }

  private revokeEntryUrls(entry: RenderedEntry): void {
    for (const u of entry.urls) {
      URL.revokeObjectURL(u)
    }
  }

  private makeCacheKey(
    chapterId: string,
    pageIndex: number,
    bucketWidth: number,
    purpose: 'page' | 'thumb',
  ): string {
    return `${chapterId}:${pageIndex}:${purpose}:${bucketWidth}`
  }

  private evictRenderedIfNeeded(): void {
    const pageEntries: RenderedEntry[] = []
    const thumbEntries: RenderedEntry[] = []
    for (const entry of this.rendered.values()) {
      if (entry.purpose === 'thumb') thumbEntries.push(entry)
      else pageEntries.push(entry)
    }

    if (thumbEntries.length > MAX_THUMBNAILS) {
      thumbEntries.sort((a, b) => a.lastUsed - b.lastUsed)
      let excess = thumbEntries.length - MAX_THUMBNAILS
      for (const entry of thumbEntries) {
        if (excess <= 0) break
        if (entry.leases > 0) continue
        this.rendered.delete(entry.key)
        this.revokeEntryUrls(entry)
        excess -= 1
      }
    }

    if (pageEntries.length > MAX_RENDERED_PAGES || this.renderedPageBytes > MAX_RENDERED_BYTES) {
      pageEntries.sort((a, b) => a.lastUsed - b.lastUsed)
      let count = pageEntries.length
      for (const entry of pageEntries) {
        if (count <= MAX_RENDERED_PAGES && this.renderedPageBytes <= MAX_RENDERED_BYTES) {
          break
        }
        if (entry.leases > 0) continue
        this.rendered.delete(entry.key)
        this.renderedPageBytes = Math.max(0, this.renderedPageBytes - entry.bytes)
        this.revokeEntryUrls(entry)
        count -= 1
      }
    }
  }

  async renderPageBlob(
    chapterId: string,
    sizeBytes: number,
    pageIndex: number,
    targetWidthPx: number,
    purpose: 'page' | 'thumb' = 'page',
    priority: 'high' | 'low' = 'high',
  ): Promise<RenderedEntry> {
    const bucketWidth = this.quantizeWidth(targetWidthPx, purpose)
    const key = this.makeCacheKey(chapterId, pageIndex, bucketWidth, purpose)

    const cached = this.rendered.get(key)
    if (cached) {
      cached.lastUsed = this.nextTick()
      return cached
    }

    const inflight = this.inflightRenders.get(key)
    if (inflight) {
      return inflight
    }

    const job = this.runWithRenderSlot(async (): Promise<RenderedEntry> => {
      const again = this.rendered.get(key)
      if (again) {
        again.lastUsed = this.nextTick()
        return again
      }

      const doc = await this.getDocument(chapterId, sizeBytes)
      const docEntry = this.docs.get(chapterId)
      if (!docEntry || docEntry.closed) {
        throw new Error('PDF document closed')
      }

      const page: PDFPageProxy = await doc.getPage(pageIndex + 1)
      const baseVp = page.getViewport({ scale: 1 })
      const baseW = Math.max(1, baseVp.width)
      const baseH = Math.max(1, baseVp.height)

      const isTallStrip = purpose === 'page' && baseH / baseW >= 4
      const effectiveTargetW = isTallStrip
        ? Math.min(bucketWidth, MAX_TALL_WEBTOON_RENDER_WIDTH)
        : bucketWidth
      let scale = effectiveTargetW / baseW
      if (baseW * scale > MAX_PAGE_RENDER_WIDTH) {
        scale = MAX_PAGE_RENDER_WIDTH / baseW
      }

      if (purpose === 'thumb') {
        const thumbMaxH = MAX_TILE_HEIGHT
        if (baseH * scale > thumbMaxH) {
          scale = thumbMaxH / baseH
        }
      } else {
        const estW = Math.max(1, Math.round(baseW * scale))
        const tileMaxH = Math.max(512, Math.min(MAX_TILE_HEIGHT, Math.floor(MAX_TILE_PIXELS / estW)))
        const maxTotalH = tileMaxH * MAX_TILES_PER_PAGE
        if (baseH * scale > maxTotalH) {
          scale = maxTotalH / baseH
        }
      }

      const fullW = Math.max(1, Math.round(baseW * scale))
      const fullH = Math.max(1, Math.round(baseH * scale))
      const tileMaxH = Math.max(512, Math.min(MAX_TILE_HEIGHT, Math.floor(MAX_TILE_PIXELS / fullW)))
      const sliceCount = purpose === 'thumb' ? 1 : Math.max(1, Math.ceil(fullH / tileMaxH))

      const fmt = getCanvasImageFormat()
      const quality = purpose === 'thumb' ? 0.78 : fmt.quality
      const urls: string[] = []
      let totalBytes = 0

      try {
        for (let sliceIdx = 0; sliceIdx < sliceCount; sliceIdx++) {
          if (docEntry.closed) {
            throw new Error('PDF document closed')
          }
          const y0 = sliceIdx * tileMaxH
          const sliceH = sliceCount === 1 ? fullH : Math.min(tileMaxH, fullH - y0)
          const viewport = page.getViewport({ scale, offsetY: -y0 })
          const canvas = document.createElement('canvas')
          canvas.width = fullW
          canvas.height = sliceH
          const ctx = canvas.getContext('2d', { alpha: false })
          if (!ctx) {
            throw new Error('2D canvas context unavailable')
          }

          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, canvas.width, canvas.height)

          const renderTask = page.render({
            canvasContext: ctx,
            viewport,
          })
          await renderTask.promise

          if (docEntry.closed) {
            canvas.width = 0
            canvas.height = 0
            throw new Error('PDF document closed')
          }

          const blob = await canvasToBlob(canvas, fmt.mime, quality)
          canvas.width = 0
          canvas.height = 0

          if (docEntry.closed) {
            throw new Error('PDF document closed')
          }

          urls.push(URL.createObjectURL(blob))
          totalBytes += blob.size
        }
      } catch (err) {
        for (const u of urls) {
          URL.revokeObjectURL(u)
        }
        page.cleanup()
        throw err
      }

      page.cleanup()

      const entry: RenderedEntry = {
        key,
        chapterId,
        pageIndex,
        purpose,
        url: urls[0] ?? '',
        urls,
        bytes: totalBytes,
        width: Math.round(baseW),
        height: Math.round(baseH),
        leases: 0,
        lastUsed: this.nextTick(),
      }
      this.rendered.set(key, entry)
      if (purpose === 'page') {
        this.renderedPageBytes += totalBytes
      }
      this.evictRenderedIfNeeded()
      return entry
    }, priority).finally(() => {
      this.inflightRenders.delete(key)
    })

    this.inflightRenders.set(key, job)
    return job
  }

  async acquirePageUrl(
    chapterId: string,
    sizeBytes: number,
    pageIndex: number,
    targetWidthPx: number,
    purpose: 'page' | 'thumb' = 'page',
  ): Promise<{ key: string; url: string; urls: string[]; width: number; height: number }> {
    const entry = await this.renderPageBlob(
      chapterId,
      sizeBytes,
      pageIndex,
      targetWidthPx,
      purpose,
      'high',
    )
    entry.leases += 1
    entry.lastUsed = this.nextTick()
    return {
      key: entry.key,
      url: entry.url,
      urls: entry.urls,
      width: entry.width,
      height: entry.height,
    }
  }

  releasePageKey(key: string | null | undefined): void {
    if (!key) return
    const entry = this.rendered.get(key)
    if (!entry) return
    entry.leases = Math.max(0, entry.leases - 1)
    entry.lastUsed = this.nextTick()
    this.evictRenderedIfNeeded()
  }

  warmPages(
    chapterId: string,
    sizeBytes: number,
    indices: number[],
    targetWidthPx: number,
  ): void {
    const docEntry = this.docs.get(chapterId)
    if (!docEntry || docEntry.closed) return
    for (const idx of indices) {
      if (idx < 0) continue
      if (docEntry.doc && idx >= docEntry.doc.numPages) continue
      void this.renderPageBlob(chapterId, sizeBytes, idx, targetWidthPx, 'page', 'low').catch(
        () => {},
      )
    }
  }

  async renderCoverBase64(chapterId: string, sizeBytes: number): Promise<string | null> {
    try {
      const doc = await this.getDocument(chapterId, sizeBytes)
      if (doc.numPages <= 0) return null
      const page = await doc.getPage(1)
      const baseVp = page.getViewport({ scale: 1 })
      const scale = Math.min(220 / Math.max(1, baseVp.width), 330 / Math.max(1, baseVp.height))
      const viewport = page.getViewport({ scale: Math.max(0.1, scale) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(viewport.width))
      canvas.height = Math.max(1, Math.round(viewport.height))
      const ctx = canvas.getContext('2d', { alpha: false })
      if (!ctx) return null
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: ctx, viewport }).promise
      page.cleanup()
      const fmt = getCanvasImageFormat()
      const dataUrl = canvas.toDataURL(fmt.mime, 0.82)
      canvas.width = 0
      canvas.height = 0
      const comma = dataUrl.indexOf(',')
      return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
    } catch {
      return null
    }
  }

  closeChapter(chapterId: string): void {
    this.browserFiles.delete(chapterId)
    const entry = this.docs.get(chapterId)
    if (entry) {
      this.destroyDocEntry(entry)
    }
    for (const [key, item] of this.rendered.entries()) {
      if (item.chapterId !== chapterId) continue
      this.rendered.delete(key)
      if (item.purpose === 'page') {
        this.renderedPageBytes = Math.max(0, this.renderedPageBytes - item.bytes)
      }
      this.revokeEntryUrls(item)
    }
  }

  clearUnleasedCache(): void {
    for (const [key, item] of this.rendered.entries()) {
      if (item.leases > 0) continue
      this.rendered.delete(key)
      if (item.purpose === 'page') {
        this.renderedPageBytes = Math.max(0, this.renderedPageBytes - item.bytes)
      }
      this.revokeEntryUrls(item)
    }
  }

  closeAll(): void {
    for (const entry of Array.from(this.docs.values())) {
      this.destroyDocEntry(entry)
    }
    this.browserFiles.clear()
    for (const item of this.rendered.values()) {
      this.revokeEntryUrls(item)
    }
    this.rendered.clear()
    this.renderedPageBytes = 0
  }
}

export const pdfEngine = new PdfEngine()
