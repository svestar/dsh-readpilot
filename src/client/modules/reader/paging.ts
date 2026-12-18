export type PageLayout = 'single' | 'double'
export type ReaderMode = 'scroll' | 'paged'

export const PAGE_GAP = 40
export const PAGE_ASPECT = 210 / 297

export function columnsFor(layout: PageLayout): number {
  return layout === 'double' ? 2 : 1
}

export interface PageMetrics {
  columns: number
  columnWidth: number
  totalColumns: number
  pageCount: number
  stride: number
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0
}

function validGap(gap: number): number {
  return Number.isFinite(gap) && gap >= 0 ? gap : PAGE_GAP
}

export function measurePageMetrics(
  viewportWidth: number,
  scrollWidth: number,
  layout: PageLayout,
  gap = PAGE_GAP,
  trailingColumns = 0,
): PageMetrics {
  const columns = columnsFor(layout)
  const g = validGap(gap)
  const width = finiteOrZero(viewportWidth)
  const columnWidth = Math.max(1, (width - g * (columns - 1)) / columns)
  const stride = columns * (columnWidth + g)
  // 双页布局在末尾补一个空栏，给奇数栏的最后一页留出滚动空间；测量时扣掉这个空栏。
  const trailing = Number.isFinite(trailingColumns) && trailingColumns > 0
    ? Math.floor(trailingColumns) * (columnWidth + g)
    : 0
  const content = Math.max(0, finiteOrZero(scrollWidth) - trailing)
  if (content <= width + 0.5) {
    return { columns, columnWidth, totalColumns: 1, pageCount: 1, stride }
  }
  const totalColumns = Math.max(1, Math.round((content + g) / (columnWidth + g)))
  const pageCount = Math.max(1, Math.ceil(totalColumns / columns))
  return { columns, columnWidth, totalColumns, pageCount, stride }
}

export function pageBounds(pageIndex: number, layout: PageLayout, totalColumns: number): { start: number; end: number } {
  const columns = columnsFor(layout)
  const total = Number.isFinite(totalColumns) && totalColumns >= 1 ? Math.floor(totalColumns) : 1
  const pageCount = Math.max(1, Math.ceil(total / columns))
  const index = clampPageIndex(pageIndex, pageCount)
  const start = index * columns + 1
  const end = Math.min(start + columns - 1, total)
  return { start, end }
}

export function clampPageIndex(pageIndex: number, pageCount: number): number {
  const count = Number.isFinite(pageCount) ? Math.floor(pageCount) : 0
  if (count < 1) return 0
  const index = Number.isFinite(pageIndex) ? Math.floor(pageIndex) : 0
  if (index < 0) return 0
  return Math.min(index, count - 1)
}

export function pageStep(layout: PageLayout): number {
  return columnsFor(layout)
}

/** 分页滚动位置：目标页起始栏，但不超过容器可滚动范围。 */
export function pageScrollLeft(
  pageIndex: number,
  page: { columns: number; pitch: number; pageCount: number },
  scrollWidth: number,
  clientWidth: number,
): number {
  const maxLeft = Math.max(0, finiteOrZero(scrollWidth) - finiteOrZero(clientWidth))
  const target = clampPageIndex(pageIndex, page.pageCount) * page.columns * page.pitch
  return Math.min(target, maxLeft)
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

/** 章内页索引映射为 0–1 比例：首页 0、末页 1；单页章节唯一页即末页。 */
export function pageFraction(pageIndex: number, pageCount: number): number {
  const count = Math.max(1, Math.floor(Number.isFinite(pageCount) ? pageCount : 1))
  const index = clampPageIndex(pageIndex, count)
  return count > 1 ? index / (count - 1) : 1
}

/** EPUB 原版分页的章内比例：尚未测量前按章首 0，已测量的单页章节仍为章末 1。 */
export function epubPagedFraction(pageIndex: number, pageCount: number, measured: boolean): number {
  return measured ? pageFraction(pageIndex, pageCount) : 0
}

/** 滚动容器的章节内比例与反向偏移，首尾分别对应 0 与 1。 */
export function scrollFraction(scrollTop: number, scrollHeight: number, clientHeight: number): number {
  const range = scrollHeight - clientHeight
  if (!Number.isFinite(range) || range <= 0 || !Number.isFinite(scrollTop)) return 0
  return clampUnit(scrollTop / range)
}

export function scrollOffset(fraction: number, scrollHeight: number, clientHeight: number): number {
  const range = scrollHeight - clientHeight
  if (!Number.isFinite(range) || range <= 0) return 0
  return clampUnit(fraction) * range
}

/** 当前渲染器的章节内比例：滚动模式读滚动位置，文本分页读块锚点，EPUB 原版读页比例。 */
export function anchorFractionOf(input: {
  mode: ReaderMode
  text: boolean
  textPageCount: number
  textFraction: number
  scroller: { scrollTop: number; scrollHeight: number; clientHeight: number } | null
  epub: boolean
  epubMeasured: boolean
  epubPage: number
  epubPageCount: number
  epubScrollFraction: number
}): number {
  if (input.mode === 'scroll') {
    if (input.epub) return clampUnit(input.epubScrollFraction)
    const scroller = input.scroller
    return scroller ? scrollFraction(scroller.scrollTop, scroller.scrollHeight, scroller.clientHeight) : 0
  }
  if (input.text && input.textPageCount > 0) return clampUnit(input.textFraction)
  if (input.epub) {
    if (!input.epubMeasured || input.epubPageCount <= 0) return 0
    return pageFraction(input.epubPage, input.epubPageCount)
  }
  return 0
}

/** 文本分页的布局签名：带章节与版式，避免跨章或换版式时旧签名让首次测量误判稳定。 */
export function layoutSignature(
  chapterId: string,
  layout: PageLayout,
  width: number,
  height: number,
  scrollWidth: number,
  pageCount: number,
  pitch: number,
): string {
  return `${chapterId}|${layout}|${width}|${height}|${scrollWidth}|${pageCount}|${pitch}`
}

export type ReaderBarSource = 'pdf' | 'epub-paged' | 'epub-scroll' | 'text-paged' | 'text-scroll'

/** 按实际渲染器选择控制栏的数据源；重排 PDF/EPUB 用文本分页器。 */
export function readerBarSource(
  format: 'txt' | 'md' | 'epub' | 'pdf' | null,
  textRenderer: boolean,
  mode: ReaderMode,
): ReaderBarSource {
  if (!textRenderer && format === 'pdf') return 'pdf'
  if (!textRenderer && format === 'epub') return mode === 'paged' ? 'epub-paged' : 'epub-scroll'
  return mode === 'paged' ? 'text-paged' : 'text-scroll'
}

/**
 * Zero-based target page for a 1-based page number typed into the page input.
 * Returns null when the input is not a usable number, so callers can ignore it
 * instead of jumping to a clamped boundary.
 */
export function pageJumpTarget(pageNumber: number, pageCount: number): number | null {
  if (!Number.isFinite(pageNumber)) return null
  const count = Math.max(1, Math.floor(Number.isFinite(pageCount) ? pageCount : 1))
  return clampPageIndex(Math.round(pageNumber) - 1, count)
}

export function pageWidthForHeight(height: number, availableWidth: number, ratio = PAGE_ASPECT): number {
  const h = finiteOrZero(height)
  const available = finiteOrZero(availableWidth)
  const r = finiteOrZero(ratio)
  if (h <= 0 || available <= 0 || r <= 0) return 0
  return Math.min(available, h * r)
}

/**
 * Page width used by the text pager: the A4 width clamped to the available space and
 * rounded to whole pixels. A fractional frame width makes every page column land on a
 * different subpixel offset than the pager's integer scroll step, so later pages drift
 * left and clip their first characters.
 */
export function alignedPageWidth(height: number, availableWidth: number, ratio = PAGE_ASPECT): number {
  return Math.round(pageWidthForHeight(height, availableWidth, ratio))
}

export function pageSpanWidth(pageWidth: number, layout: PageLayout, gap = PAGE_GAP): number {
  const width = finiteOrZero(pageWidth)
  if (width <= 0) return 0
  if (layout !== 'double') return width
  if (!Number.isFinite(gap) || gap < 0) return 0
  return width * 2 + gap
}
/** Character-weighted reading percentage at a page inside one chapter. */
export function chapterPercent(
  chapters: ReadonlyArray<{ chars?: number }>,
  chapterIndex: number,
  pageIndex: number,
  pageCount: number,
): number {
  const weights = chapters.map(chapter => Math.max(1, Number(chapter.chars) || 1))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  if (total <= 0) return 0
  const index = Math.max(0, Math.min(chapterIndex, weights.length - 1))
  const before = weights.slice(0, index).reduce((sum, weight) => sum + weight, 0)
  const fraction = pageFraction(pageIndex, pageCount)
  return Math.max(0, Math.min(100, ((before + weights[index] * fraction) / total) * 100))
}

/** Character-weighted reading percentage at a block-anchored chapter fraction. */
export function chapterFractionPercent(
  chapters: ReadonlyArray<{ chars?: number }>,
  chapterIndex: number,
  fraction: number,
): number {
  const weights = chapters.map(chapter => Math.max(1, Number(chapter.chars) || 1))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  if (total <= 0) return 0
  const index = Math.max(0, Math.min(chapterIndex, weights.length - 1))
  const before = weights.slice(0, index).reduce((sum, weight) => sum + weight, 0)
  const value = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0
  return Math.max(0, Math.min(100, ((before + weights[index] * value) / total) * 100))
}

/** PDF visual pages are already absolute, so progress follows the page number. */
export function pdfPagePercent(page: number, pageCount: number): number {
  if (!Number.isFinite(pageCount) || pageCount <= 0) return 0
  const index = Math.max(0, Math.min(page - 1, pageCount))
  const span = Math.max(1, pageCount - 1)
  return Math.max(0, Math.min(100, (index / span) * 100))
}
export interface ReaderCapabilities {
  source: boolean
  flows: ReaderMode[]
  spread: boolean
  fontSize: boolean
  zoom: boolean
}

export function readerCapabilities(format: 'txt' | 'md' | 'epub' | 'pdf', reflow: boolean, scanOnly = false): ReaderCapabilities {
  if (scanOnly) {
    return { source: false, flows: ['paged'], spread: true, fontSize: false, zoom: true }
  }
  if (format === 'txt' || format === 'md') {
    return { source: false, flows: ['paged', 'scroll'], spread: true, fontSize: true, zoom: false }
  }
  if (format === 'pdf') {
    return { source: true, flows: ['paged'], spread: !reflow, fontSize: reflow, zoom: !reflow }
  }
  return { source: true, flows: ['paged', 'scroll'], spread: true, fontSize: reflow, zoom: false }
}
export interface ReadingAnchor {
  chapterId: string
  fraction: number
  token: number
}
export function anchorPage(fraction: number, pageCount: number): number {
  const count = Math.max(1, Math.floor(Number.isFinite(pageCount) ? pageCount : 1))
  const value = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0
  return Math.round(value * (count - 1))
}
