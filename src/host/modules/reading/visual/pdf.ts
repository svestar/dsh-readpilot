import { readFile, stat } from 'node:fs/promises'
import { createCanvas } from '@napi-rs/canvas'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PdfTextItem } from '../../../../shared/contracts/reading.ts'
import { pdfWasmUrl } from './pdfjs.ts'
import {
  DEFAULT_MAX_CACHE_BYTES,
  pruneCache,
  readCache,
  RENDER_VERSION,
  writeCache,
} from './pdf-cache.ts'

export type { PdfTextItem } from '../../../../shared/contracts/reading.ts'

const MIN_SCALE = 0.5
const MAX_SCALE = 3
const MAX_PAGES = 2000
const DEFAULT_SCALE = 1.5
/** The cache walk stats every page; keep it off the per-page render path. */
const PRUNE_INTERVAL_MS = 60 * 1000

export interface PdfPageResult {
  png: Buffer
  width: number
  height: number
  pageCount: number
  textItems: PdfTextItem[]
}

/** 页面视口尺寸：未取整，调用方按最终缩放换算后自行取整。 */
export interface PdfPageSize {
  width: number
  height: number
  pageCount: number
}

export interface PdfRenderRequest {
  bookId: string
  filePath: string
  page: number
  scale?: number
}

export interface PdfRenderer {
  render(request: PdfRenderRequest): Promise<PdfPageResult>
  /** 只读页面视口尺寸与页数：不渲染位图、不提取文本项，也不读写缓存。 */
  measure(request: PdfRenderRequest): Promise<PdfPageSize>
}

type PdfLoadingTask = ReturnType<typeof getDocument>
type PdfDocument = Awaited<PdfLoadingTask['promise']>

interface CachedPdf {
  mtimeMs: number
  size: number
  task: PdfLoadingTask
  pdf: PdfDocument
  lastUsed: number
}

/** Open documents stay resident; keep a small, bounded working set. */
const MAX_CACHED_DOCUMENTS = 4
const MAX_CACHED_DOCUMENT_BYTES = 256 * 1024 * 1024

function assertBookId(bookId: unknown): string {
  if (typeof bookId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(bookId)) {
    throw new Error('bookId must match [A-Za-z0-9_-]{1,64}')
  }
  return bookId
}

function assertScale(scale: unknown): number {
  if (typeof scale !== 'number' || !Number.isFinite(scale) || scale < MIN_SCALE || scale > MAX_SCALE) {
    throw new Error(`scale must be a number between ${MIN_SCALE} and ${MAX_SCALE}`)
  }
  return scale
}

function textItemsOf(content: any, viewport: any): PdfTextItem[] {
  const items: PdfTextItem[] = []
  for (const item of content.items) {
    if (!item || typeof item.str !== 'string' || item.str.length === 0) continue
    const transform = item.transform
    if (!Array.isArray(transform) || transform.length < 6) continue
    const [left, baseline] = viewport.convertToViewportPoint(transform[4], transform[5])
    const fontSize = Math.max(1, Math.hypot(transform[2], transform[3]) * viewport.scale)
    const width = Math.max(1, (Number.isFinite(item.width) ? item.width : 0) * viewport.scale)
    const height = Math.max(fontSize, (Number.isFinite(item.height) ? item.height : 0) * viewport.scale)
    items.push({
      text: item.str,
      left: Math.round(left * 100) / 100,
      top: Math.round((baseline - fontSize) * 100) / 100,
      width: Math.round(width * 100) / 100,
      height: Math.round(height * 100) / 100,
      fontSize: Math.round(fontSize * 100) / 100,
    })
  }
  return items
}

export function createPdfPageRenderer({ cacheDir, maxCacheBytes = DEFAULT_MAX_CACHE_BYTES }: { cacheDir?: string; maxCacheBytes?: number } = {}): PdfRenderer {
  if (typeof cacheDir !== 'string' || !cacheDir) throw new Error('cacheDir is required')
  const cacheRoot = cacheDir
  const inflight = new Map<string, Promise<PdfPageResult>>()
  const documents = new Map<string, CachedPdf>()
  const documentLoads = new Map<string, Promise<CachedPdf>>()
  let lastPruneAt = 0

  function pruneDocuments(): void {
    if (documents.size <= 1) return
    let bytes = 0
    for (const entry of documents.values()) bytes += entry.size
    if (documents.size <= MAX_CACHED_DOCUMENTS && bytes <= MAX_CACHED_DOCUMENT_BYTES) return
    const entries = [...documents.entries()].sort((left, right) => left[1].lastUsed - right[1].lastUsed)
    for (const [id, entry] of entries) {
      if (documents.size <= MAX_CACHED_DOCUMENTS && bytes <= MAX_CACHED_DOCUMENT_BYTES) break
      documents.delete(id)
      bytes -= entry.size
      void entry.task.destroy().catch(() => {})
    }
  }

  async function loadDocument(id: string, filePath: string, info: { mtimeMs: number; size: number }): Promise<CachedPdf> {
    const pending = documentLoads.get(id)
    if (pending) return pending
    const task = (async () => {
      const data = new Uint8Array(await readFile(filePath))
      const loadingTask = getDocument({
        data,
        useSystemFonts: false,
        isEvalSupported: false,
        disableFontFace: true,
        wasmUrl: pdfWasmUrl(),
        verbosity: 0,
      } as any)
      try {
        const pdf = await loadingTask.promise
        if (pdf.numPages > MAX_PAGES) {
          throw new Error(`PDF 页数超过 ${MAX_PAGES} 页上限（共 ${pdf.numPages} 页）`)
        }
        const entry: CachedPdf = { mtimeMs: info.mtimeMs, size: info.size, task: loadingTask, pdf, lastUsed: Date.now() }
        const previous = documents.get(id)
        documents.set(id, entry)
        if (previous) void previous.task.destroy().catch(() => {})
        pruneDocuments()
        return entry
      } catch (error) {
        await loadingTask.destroy()
        throw error
      }
    })()
    const clear = () => {
      if (documentLoads.get(id) === task) documentLoads.delete(id)
    }
    documentLoads.set(id, task)
    void task.then(clear, clear)
    return task
  }

  async function documentFor(id: string, filePath: string, info: { mtimeMs: number; size: number }): Promise<CachedPdf> {
    const cached = documents.get(id)
    if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
      cached.lastUsed = Date.now()
      return cached
    }
    const pending = documentLoads.get(id)
    if (pending) {
      const loaded = await pending
      if (loaded.mtimeMs === info.mtimeMs && loaded.size === info.size) return loaded
    }
    return loadDocument(id, filePath, info)
  }

  async function renderPage({ bookId, filePath, page, scale = DEFAULT_SCALE }: PdfRenderRequest): Promise<PdfPageResult> {
    const id = assertBookId(bookId)
    if (typeof filePath !== 'string' || !filePath) throw new Error('filePath is required')
    if (!Number.isInteger(page) || page < 1) throw new Error('page must be a positive integer')
    const zoom = assertScale(scale)

    const key = `${id}/${page}@${zoom}`
    const pending = inflight.get(key)
    if (pending) return pending
    const task = (async () => {
      const info = await stat(filePath)
      const cached = await readCache(cacheRoot, bookId, page, scale)
      if (
        cached
        && cached.meta
        && cached.meta.sourceMtimeMs === info.mtimeMs
        && cached.meta.sourceSize === info.size
      ) {
        return {
          png: cached.png,
          width: cached.meta.width,
          height: cached.meta.height,
          pageCount: cached.meta.pageCount,
          textItems: cached.meta.textItems,
        }
      }

      const entry = await documentFor(id, filePath, info)
      const pdf = entry.pdf
      if (page > pdf.numPages) {
        throw new Error(`page ${page} exceeds page count ${pdf.numPages}`)
      }
      const pdfPage = await pdf.getPage(page)
      try {
        const viewport = pdfPage.getViewport({ scale })
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
        const context = canvas.getContext('2d')
        await pdfPage.render({ canvasContext: context, viewport, canvas } as any).promise
        const png = canvas.toBuffer('image/png')
        const content = await pdfPage.getTextContent()
        const textItems = textItemsOf(content, viewport)
        const result = {
          png,
          width: canvas.width,
          height: canvas.height,
          pageCount: pdf.numPages,
          textItems,
        }
        await writeCache(cacheRoot, bookId, page, scale, png, {
          rendererVersion: RENDER_VERSION,
          sourceMtimeMs: entry.mtimeMs,
          sourceSize: entry.size,
          width: result.width,
          height: result.height,
          pageCount: result.pageCount,
          textItems,
        })
        const now = Date.now()
        if (now - lastPruneAt >= PRUNE_INTERVAL_MS) {
          lastPruneAt = now
          await pruneCache(cacheRoot, maxCacheBytes)
        }
        return result
      } finally {
        pdfPage.cleanup()
      }
    })().finally(() => inflight.delete(key))
    inflight.set(key, task)
    return task
  }

  async function measurePage({ bookId, filePath, page, scale = DEFAULT_SCALE }: PdfRenderRequest): Promise<PdfPageSize> {
    const id = assertBookId(bookId)
    if (typeof filePath !== 'string' || !filePath) throw new Error('filePath is required')
    if (!Number.isInteger(page) || page < 1) throw new Error('page must be a positive integer')
    const zoom = assertScale(scale)

    const info = await stat(filePath)
    const entry = await documentFor(id, filePath, info)
    if (page > entry.pdf.numPages) {
      throw new Error(`page ${page} exceeds page count ${entry.pdf.numPages}`)
    }
    const pdfPage = await entry.pdf.getPage(page)
    try {
      const viewport = pdfPage.getViewport({ scale: zoom })
      return { width: viewport.width, height: viewport.height, pageCount: entry.pdf.numPages }
    } finally {
      pdfPage.cleanup()
    }
  }

  return { render: renderPage, measure: measurePage }
}
