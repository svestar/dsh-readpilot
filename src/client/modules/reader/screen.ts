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

/** 内容指纹区分保留时间戳的替换；旧记录缺 contentKey 时退回 mtime。 */
export function bookContentVersion(book: { contentKey?: string; mtimeMs: number }): string {
  return book.contentKey || String(Math.floor(book.mtimeMs))
}

/** 页面图片地址；预取与渲染共用，保证两条路径命中同一份浏览器缓存。 */
export function pdfPageUrl(bookId: string, page: number, scale: number, version: number | string): string {
  const encoded = typeof version === 'number' ? String(Math.floor(version)) : encodeURIComponent(version)
  return `/api/dsh-readpilot/pdf-page?bookId=${encodeURIComponent(bookId)}&page=${page}&scale=${scale}&v=${encoded}`
}

/** PDF 视觉目标：手动缩放优先，没有存过缩放时先用兜底值，尺寸到达后由 useVisual 换成自适应值。 */
export function pdfVisual(page: number): VisualPdf {
  return { kind: 'pdf', page, scale: readPdfScale() ?? DEFAULT_PDF_SCALE }
}

/**
 * 扫描版 PDF 的目录只有一项，页码只能从已存百分比反推；
 * 打开书籍、面板重挂与侧栏打开共用这一个换算，保证落在同一页。
 */
export function pdfPageFromProgress(percent: unknown, pageCount: unknown): number | null {
  const total = Number(pageCount)
  const value = Number(percent)
  if (!Number.isFinite(total) || total < 1 || !Number.isFinite(value)) return null
  const count = Math.max(1, Math.floor(total))
  const clamped = Math.max(0, Math.min(100, value))
  return Math.max(1, Math.min(count, Math.round((clamped / 100) * (count - 1)) + 1))
}

export interface OpenProgressTarget {
  target: TocItem | undefined
  /** 已存进度的章节不在目录中：记录保留但无法还原，不套用旧章内比例。 */
  unresolved: boolean
  fraction?: number
}

/** 打开书籍时按已存进度定位章节；缺失章节回退目录首项并标记未消歧。 */
export function openProgressTarget(detail: BookDetail): OpenProgressTarget {
  const flagged = detail.progress?.chapterUnresolved === true
  const savedId = detail.progress?.chapterId
  const matched = !flagged && savedId ? detail.toc.find(item => item.id === savedId) : undefined
  const raw = detail.progress?.chapterFraction
  const unresolved = flagged || Boolean(savedId && !matched)
  const fraction = !unresolved && typeof raw === 'number' && Number.isFinite(raw)
    ? Math.max(0, Math.min(1, raw))
    : undefined
  return {
    target: matched ?? detail.toc[0],
    unresolved,
    ...(fraction === undefined ? {} : { fraction }),
  }
}

/** 解锁后清掉本地 detail 中无法对应的旧进度，避免面板重挂按缓存重新上锁。 */
function clearUnresolvedProgress(detail: BookDetail): BookDetail {
  return openProgressTarget(detail).unresolved ? { ...detail, progress: null } : detail
}

/** 解锁或接受合法宿主进度后，清除屏幕缓存里的未对应旧进度；无需清理时返回原对象。 */
export function clearUnresolvedScreen(previous: Screen): Screen {
  if (previous.kind !== 'book') return previous
  const detail = clearUnresolvedProgress(previous.detail)
  return detail === previous.detail ? previous : { ...previous, detail }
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

/**
 * Rebuild the visual state for a chapter, e.g. after the panel remounts.
 * 传入已存进度时，PDF 原版按进度页码还原；没有页数或百分比时退回目录项页码。
 */
export function visualForChapter(
  detail: BookDetail,
  chapterId: string | undefined,
  reflow = false,
  progress: BookDetail['progress'] = null,
): Visual | null {
  if (!detail || !chapterId) return null
  const visual = visualForItem(detail, detail.toc.find(item => item.id === chapterId), reflow)
  if (visual?.kind !== 'pdf') return visual
  const unresolved = progress?.chapterUnresolved === true
    || Boolean(progress?.chapterId && !detail.toc.some(item => item.id === progress.chapterId))
  const savedChapter = !progress?.chapterId || progress.chapterId === chapterId
  const page = unresolved || !savedChapter ? null : pdfPageFromProgress(progress?.percent, detail.pageCount)
  return page === null ? visual : { ...visual, page }
}

type VisualUpdater = (value: Visual | null | ((previous: Visual | null) => Visual | null)) => void

let pdfPageRestore: { bookId: string | null; setVisual: VisualUpdater } | null = null

/** 主面板登记"按已存进度还原 PDF 页码"的入口，返回清理函数。 */
export function setReaderPdfPageRestore(bookId: string | null, setVisual: VisualUpdater): () => void {
  pdfPageRestore = { bookId, setVisual }
  return () => {
    if (pdfPageRestore?.setVisual === setVisual) pdfPageRestore = null
  }
}

/** 进度刷新得到已存页码后调用；没有登记入口或书已换时忽略。 */
export function restoreReaderPdfPage(bookId: string, page: number): void {
  const target = pdfPageRestore
  if (!target || target.bookId !== bookId) return
  target.setVisual(previous => previous?.kind === 'pdf' && previous.page !== page
    ? { ...previous, page }
    : previous)
}
