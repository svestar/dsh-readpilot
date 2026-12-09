import type { BookDetail, Screen, TocItem, Visual, VisualPdf } from '../../lib/types.ts'

let lastScreen: Screen = { kind: 'library' }

export function currentReaderScreen(): Screen {
  return lastScreen
}

export function rememberReaderScreen(screen: Screen): void {
  lastScreen = screen
}

/** 页面尺寸到达前、或容器还没量出宽度时的兜底缩放。 */
export const DEFAULT_PDF_SCALE = 1.5
/** 自适应缩放让页面占据的正文列宽比例。 */
const PDF_COLUMN_RATIO = 0.85
const MIN_PDF_SCALE = 1
const MAX_PDF_SCALE = 3
export const PDF_SCALE_KEY = 'dsh-readpilot.pdf-scale'

export interface PdfScaleBox {
  width: number
  height: number
}

/** 手动缩放值夹到工具栏允许的 1–3，并保留两位小数，避免缩放值产生无意义的缓存碎片。 */
function normalizePdfScale(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const scale = Number(value)
  if (!Number.isFinite(scale)) return null
  return Math.min(MAX_PDF_SCALE, Math.max(MIN_PDF_SCALE, Math.round(scale * 100) / 100))
}

/** 用户手动缩放过的值；没有存过时返回 null，表示仍按容器自适应。 */
export function readPdfScale(): number | null {
  try {
    return normalizePdfScale(window.localStorage.getItem(PDF_SCALE_KEY))
  } catch {
    return null
  }
}

export function savePdfScale(value: number): void {
  try {
    window.localStorage.setItem(PDF_SCALE_KEY, String(normalizePdfScale(value) ?? MIN_PDF_SCALE))
  } catch {
    // PDF 缩放偏好写入失败不影响阅读。
  }
}

export function clampPdfScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PDF_SCALE
  return Math.min(MAX_PDF_SCALE, Math.max(MIN_PDF_SCALE, Math.round(value * 100) / 100))
}

/**
 * 按正文容器与页面原始宽高算初始缩放：页面宽度占列宽的 85%，
 * 同时不让位图高度超出容器可用高度（超出时显示层只会再缩回去）。
 */
export function adaptivePdfScale(box: PdfScaleBox, size: PdfScaleBox): number {
  const width = Number.isFinite(box.width) ? box.width : 0
  const height = Number.isFinite(box.height) ? box.height : 0
  const pageWidth = Number.isFinite(size.width) ? size.width : 0
  const pageHeight = Number.isFinite(size.height) ? size.height : 0
  if (width <= 0 || pageWidth <= 0) return DEFAULT_PDF_SCALE
  const byWidth = (width * PDF_COLUMN_RATIO) / pageWidth
  const byHeight = height > 0 && pageHeight > 0 ? height / pageHeight : Number.POSITIVE_INFINITY
  return clampPdfScale(Math.min(byWidth, byHeight))
}

/** 页面图片地址；预取与渲染共用，保证两条路径命中同一份浏览器缓存。 */
export function pdfPageUrl(bookId: string, page: number, scale: number, mtimeMs: number): string {
  return `/api/dsh-readpilot/pdf-page?bookId=${encodeURIComponent(bookId)}&page=${page}&scale=${scale}&v=${Math.floor(mtimeMs)}`
}

/** PDF 视觉目标：手动缩放优先，没有存过缩放时先用兜底值，尺寸到达后由 useVisual 换成自适应值。 */
export function pdfVisual(page: number): VisualPdf {
  return { kind: 'pdf', page, scale: readPdfScale() ?? DEFAULT_PDF_SCALE }
}

/** Pick the visual rendering for one TOC entry; text formats have none. */
export function visualForItem(detail: BookDetail, item: TocItem | undefined, reflow = false): Visual | null {
  if (!detail || !item) return null
  if (detail.book.format === 'pdf') {
    if (reflow) return null
    return pdfVisual(Number.isInteger(item.page) ? item.page! : 1)
  }
  if (detail.book.format === 'epub' && typeof item.href === 'string' && item.href) {
    if (reflow) return null
    return { kind: 'epub', href: item.href }
  }
  return null
}

/** Rebuild the visual state for a chapter, e.g. after the panel remounts. */
export function visualForChapter(detail: BookDetail, chapterId: string | undefined, reflow = false): Visual | null {
  if (!detail || !chapterId) return null
  return visualForItem(detail, detail.toc.find(item => item.id === chapterId), reflow)
}
