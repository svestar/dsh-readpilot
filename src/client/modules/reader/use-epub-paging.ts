import { React } from '../../runtime.ts'
import { applyPaletteToFrame } from '../../lib/preferences.ts'
import { PAGE_GAP, anchorPage, clampPageIndex, columnsFor, measurePageMetrics, pageBounds, pageJumpTarget, scrollFraction, scrollOffset } from './paging.ts'
import { readEpubFrameError, type EpubFrameError } from './epub-frame.ts'
import type { PageLayout, PageMetrics, ReadingAnchor, ReaderMode } from './paging.ts'
import type { ReaderPalette } from '../../lib/preferences.ts'
import type { StateSetter } from '../../runtime.ts'
import type { Screen, Selection, SelectChapter, Visual } from '../../lib/types.ts'

const EPUB_PAGING_STYLE_ID = 'dsh-readpilot-paging'
const EPUB_TRAILING_COLUMN_ID = 'dsh-readpilot-paging-tail'
const EPUB_WHEEL_THRESHOLD = 40

function applyEpubPagingStyle(doc: Document, layout: PageLayout): void {
  let style = doc.getElementById(EPUB_PAGING_STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = doc.createElement('style')
    style.id = EPUB_PAGING_STYLE_ID
    ;(doc.head ?? doc.documentElement).appendChild(style)
  }
  style.textContent = `html { height: 100%; column-count: ${columnsFor(layout)}; column-gap: ${PAGE_GAP}px; column-fill: auto; overflow: hidden; } body { margin: 0 !important; height: 100%; }`
  const existing = doc.getElementById(EPUB_TRAILING_COLUMN_ID)
  if (layout !== 'double') { existing?.remove(); return }
  if (existing) return
  // 双页布局末尾补一空栏，奇数栏的最后一页才能滚到自身起始栏而不重复上一栏。
  const tail = doc.createElement('div')
  tail.id = EPUB_TRAILING_COLUMN_ID
  tail.setAttribute('aria-hidden', 'true')
  tail.setAttribute('style', 'height: 100%; break-before: column;')
  ;(doc.body ?? doc.documentElement).appendChild(tail)
}

function removeEpubPagingStyle(doc: Document | null | undefined): void {
  doc?.getElementById(EPUB_PAGING_STYLE_ID)?.remove()
  doc?.getElementById(EPUB_TRAILING_COLUMN_ID)?.remove()
}

function readyEpubDocument(frame: HTMLIFrameElement | null | undefined): Document | null {
  const doc = frame?.contentDocument
  if (!doc?.documentElement || doc.readyState === 'loading') return null
  const source = frame?.src
  if (source && doc.URL !== source) return null
  return doc
}

function measureEpubDocument(doc: Document, layout: PageLayout): PageMetrics {
  applyEpubPagingStyle(doc, layout)
  const html = doc.documentElement
  // Columns lay out at the fractional iframe width while clientWidth rounds to whole
  // pixels; the rounded width made every page drift left and clip its first characters.
  const computedWidth = doc.defaultView ? Number.parseFloat(doc.defaultView.getComputedStyle(html).width) : Number.NaN
  const width = Number.isFinite(computedWidth) && computedWidth > 0 ? computedWidth : html.clientWidth
  return measurePageMetrics(width, html.scrollWidth, layout, PAGE_GAP, layout === 'double' ? 1 : 0)
}

function scrollEpubPage(frame: HTMLIFrameElement | null | undefined, page: number, stride: number): void {
  const doc = frame?.contentDocument
  if (doc) doc.documentElement.scrollLeft = page * stride
}

interface EpubPagingOptions {
  screen: Screen
  bookId?: string
  visual: Visual | null
  readingMode?: ReaderMode
  layout?: PageLayout
  anchor?: ReadingAnchor | null
  selectChapter: SelectChapter
  palette: ReaderPalette
  setSelection: StateSetter<Selection | null>; onUserNavigate?: () => void
}

export function useEpubPaging({
  screen,
  bookId = screen.kind === 'book' ? screen.detail.book.id : '',
  visual,
  readingMode = 'paged',
  layout = 'single',
  anchor,
  selectChapter,
  palette, setSelection, onUserNavigate,
}: EpubPagingOptions) {
  const appliedAnchorRef = React.useRef(0)
  const [epubReady, setEpubReady] = React.useState(0); const [epubMeasured, setEpubMeasured] = React.useState(false)
  const [epubPage, setEpubPage] = React.useState(0); const [epubPageCount, setEpubPageCount] = React.useState(1)
  const [epubPageInput, setEpubPageInput] = React.useState('1')
  const [epubPageStart, setEpubPageStart] = React.useState(1); const [epubPageEnd, setEpubPageEnd] = React.useState(1)
  const [epubPageTotal, setEpubPageTotal] = React.useState(1); const [epubScrollFraction, setEpubScrollFraction] = React.useState(0)
  const [epubError, setEpubError] = React.useState<EpubFrameError | null>(null)
  const [epubRetryKey, setEpubRetryKey] = React.useState(0)
  const epubFrameRef = React.useRef<HTMLIFrameElement | null>(null)

  const epubCleanupRef = React.useRef<(() => void) | null>(null); const epubPageRef = React.useRef(0)
  const epubPageCountRef = React.useRef(1); const epubStrideRef = React.useRef(0)
  const epubTotalRef = React.useRef(1); const epubMeasuredRef = React.useRef(false)
  const epubPendingLastRef = React.useRef<string | null>(null); const epubTurnRef = React.useRef<object | null>(null)
  const goEpubPageRef = React.useRef<(delta: number) => void>(() => {})

  const epubHref = visual?.kind === 'epub' ? visual.href : null
  const epubChapterId = screen.kind === 'book' ? screen.content.chapterId : ''
  const epubPaged = readingMode === 'paged' && screen.kind === 'book' && visual?.kind === 'epub'
  const epubScroll = !epubPaged && screen.kind === 'book' && visual?.kind === 'epub'

  React.useEffect(() => () => { epubTurnRef.current = null; epubCleanupRef.current?.(); epubCleanupRef.current = null }, [visual?.kind === 'epub' ? visual.href : null, bookId])

  const setEpubBounds = (start: number, end: number, total: number) => {
    setEpubPageTotal(total); setEpubPageStart(start); setEpubPageEnd(end)
  }

  const resetEpubState = React.useCallback(() => {
    epubPageRef.current = 0; epubPageCountRef.current = 1; epubStrideRef.current = 0; epubTotalRef.current = 1
    epubMeasuredRef.current = false; setEpubMeasured(false); setEpubPage(0); setEpubPageCount(1); setEpubBounds(1, 1, 1)
  }, [])

  const onEpubLoad = React.useCallback((event: any) => {
    const frame = event.currentTarget as HTMLIFrameElement
    const doc = frame.contentDocument
    epubCleanupRef.current?.(); epubCleanupRef.current = null
    if (!doc) return
    const failure = readEpubFrameError(doc)
    if (failure) {
      epubTurnRef.current = null
      setEpubError(failure)
      resetEpubState()
      return
    }
    setEpubError(null)
    applyPaletteToFrame(frame, palette)
    setEpubReady(previous => previous + 1)
    const handler = () => {
      const selected = doc.getSelection()
      if (!selected) return
      const text = selected.toString().trim()
      if (!text || !selected.rangeCount) return
      const range = selected.getRangeAt(0)
      const rect = range.getBoundingClientRect()
      const frameRect = frame.getBoundingClientRect()
      setSelection({
        text: text.slice(0, 2000),
        blockIndex: 0,
        offset: 0,
        x: Math.min(Math.max(frameRect.left + rect.left + rect.width / 2, 120), window.innerWidth - 120),
        y: frameRect.top + rect.top,
      })
    }
    doc.addEventListener('mouseup', handler)
    const bump = () => setEpubReady(previous => previous + 1)
    const images = Array.from(doc.images ?? [])
    for (const image of images) {
      if (!image.complete) image.addEventListener('load', bump, { once: true })
    }
    if (doc.fonts?.ready) doc.fonts.ready.then(bump).catch(() => {})
    epubCleanupRef.current = () => {
      doc.removeEventListener('mouseup', handler)
      for (const image of images) image.removeEventListener('load', bump)
    }
  }, [palette, resetEpubState, setSelection])
  React.useEffect(() => { if (visual?.kind === 'epub' && epubFrameRef.current) applyPaletteToFrame(epubFrameRef.current, palette) }, [palette, visual?.kind === 'epub' ? visual.href : null, bookId])
  React.useEffect(() => { setEpubError(null) }, [bookId, epubHref])

  /** 清空错误并递增加载 key，重新请求 iframe；不可重试错误保持原状。 */
  const retryEpub = React.useCallback(() => {
    if (epubError && !epubError.retryable) return; epubTurnRef.current = null; setEpubError(null); resetEpubState(); setEpubRetryKey(previous => previous + 1)
  }, [epubError, resetEpubState])

  const goEpubChapter = React.useCallback((delta: number) => {
    epubTurnRef.current = null
    epubPendingLastRef.current = null
    if (screen.kind !== 'book') return
    const index = screen.detail.toc.findIndex(item => item.id === screen.content.chapterId)
    const next = screen.detail.toc[index + delta]
    if (next) void selectChapter(screen.detail.book.id, next.id)
  }, [screen, selectChapter])

  /** 把当前页落到指定索引并同步滚动位置、页范围与输入框。 */
  const applyEpubPage = React.useCallback((next: number) => {
    epubPageRef.current = next
    setEpubPage(next)
    const total = epubTotalRef.current
    const bounds = pageBounds(next, layout, total)
    setEpubBounds(bounds.start, bounds.end, total)
    scrollEpubPage(epubFrameRef.current, next, epubStrideRef.current)
    onUserNavigate?.()
  }, [layout, onUserNavigate])

  const goEpubPage = React.useCallback((delta: number) => {
    if (!epubPaged || !epubMeasuredRef.current || screen.kind !== 'book') return
    const direction = delta > 0 ? 1 : delta < 0 ? -1 : 0
    if (!direction) return
    const next = epubPageRef.current + direction
    if (next >= 0 && next < epubPageCount) {
      applyEpubPage(next)
      return
    }
    const toc = screen.detail.toc
    const index = toc.findIndex(item => item.id === screen.content.chapterId)
    if (index < 0) return
    const target = toc[index + direction]
    if (!target) return
    const previousPage = epubPageRef.current
    const turn = {}
    epubTurnRef.current = turn
    epubPendingLastRef.current = direction < 0 ? target.id : null
    epubMeasuredRef.current = false; setEpubMeasured(false)
    if (direction > 0) {
      epubPageRef.current = 0
      setEpubPage(0)
    }
    void selectChapter(screen.detail.book.id, target.id).then(ok => {
      if (epubTurnRef.current !== turn) return
      epubTurnRef.current = null
      if (ok) return
      // 切章失败时恢复当前章节的页码与可翻页状态，并清掉待回翻标记。
      epubPendingLastRef.current = null
      epubMeasuredRef.current = true; setEpubMeasured(true)
      epubPageRef.current = previousPage
      setEpubPage(previousPage)
    })
  }, [applyEpubPage, epubPageCount, epubPaged, screen, selectChapter])

  React.useEffect(() => { goEpubPageRef.current = goEpubPage }, [goEpubPage])

  /** Jump to an absolute 1-based page inside the current EPUB chapter. */
  const goToEpubPage = React.useCallback((pageNumber: number) => {
    if (!epubPaged || !epubMeasuredRef.current) return
    const target = pageJumpTarget(pageNumber, epubPageCount)
    if (target === null || target === epubPageRef.current) return
    applyEpubPage(target)
  }, [applyEpubPage, epubPageCount, epubPaged])

  React.useEffect(() => { setEpubPageInput(String(epubPage + 1)) }, [epubPage])

  React.useEffect(() => {
    epubTurnRef.current = null; epubPendingLastRef.current = null; resetEpubState()
  }, [layout, readingMode, resetEpubState, bookId])

  React.useEffect(() => {
    epubTurnRef.current = null
    if (!epubPaged) return
    if (epubPendingLastRef.current !== null && epubPendingLastRef.current === epubChapterId) {
      epubPageRef.current = 0
      epubMeasuredRef.current = false; setEpubMeasured(false)
      setEpubPage(0)
      return
    }
    epubPendingLastRef.current = null
    resetEpubState()
  }, [epubChapterId, epubHref, epubPaged, resetEpubState, bookId])

  React.useEffect(() => {
    const frame = epubFrameRef.current
    if (!epubPaged) {
      const doc = frame?.contentDocument
      if (doc) {
        removeEpubPagingStyle(doc)
        doc.documentElement.scrollLeft = 0
      }
      resetEpubState()
      return
    }
    if (!readyEpubDocument(frame)) return
    let animationFrame = 0
    let lastSize = ''
    const measure = () => {
      animationFrame = 0
      const doc = readyEpubDocument(frame)
      if (!doc) return
      const metrics = measureEpubDocument(doc, layout)
      lastSize = frame ? `${frame.clientWidth}x${frame.clientHeight}` : ''
      const pendingLast = epubPendingLastRef.current !== null && epubPendingLastRef.current === epubChapterId
      let page = clampPageIndex(pendingLast ? metrics.pageCount - 1 : epubPageRef.current, metrics.pageCount)
      if (anchor && anchor.chapterId === epubChapterId && anchor.token !== appliedAnchorRef.current) {
        appliedAnchorRef.current = anchor.token
        page = clampPageIndex(anchorPage(anchor.fraction, metrics.pageCount), metrics.pageCount)
      }
      epubPageRef.current = page
      epubPageCountRef.current = metrics.pageCount
      epubStrideRef.current = metrics.stride
      epubTotalRef.current = metrics.totalColumns
      epubMeasuredRef.current = true; setEpubMeasured(true)
      const bounds = pageBounds(page, layout, metrics.totalColumns)
      setEpubPage(page)
      setEpubPageCount(metrics.pageCount)
      setEpubBounds(bounds.start, bounds.end, metrics.totalColumns)
      doc.documentElement.scrollLeft = page * metrics.stride
      if (pendingLast) epubPendingLastRef.current = null
    }
    const schedule = () => {
      if (frame && `${frame.clientWidth}x${frame.clientHeight}` === lastSize) return
      if (animationFrame) cancelAnimationFrame(animationFrame)
      animationFrame = requestAnimationFrame(measure)
    }
    schedule()
    let observer: ResizeObserver | null = null
    if (frame && typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(schedule)
      observer.observe(frame)
    }
    return () => {
      if (animationFrame) cancelAnimationFrame(animationFrame)
      observer?.disconnect()
    }
  }, [bookId, epubChapterId, epubHref, epubPaged, epubReady, layout, resetEpubState, anchor?.token])

  React.useEffect(() => {
    if (!epubScroll) { setEpubScrollFraction(0); return }
    const doc = readyEpubDocument(epubFrameRef.current)
    if (!doc) { setEpubScrollFraction(0); return }
    const html = doc.documentElement
    const read = () => setEpubScrollFraction(scrollFraction(html.scrollTop, html.scrollHeight, html.clientHeight))
    if (anchor && anchor.chapterId === epubChapterId && anchor.token !== appliedAnchorRef.current) {
      appliedAnchorRef.current = anchor.token
      html.scrollTop = scrollOffset(anchor.fraction, html.scrollHeight, html.clientHeight)
    }
    read()
    let raf = 0
    const onScroll = () => {
      onUserNavigate?.(); if (raf) return
      raf = requestAnimationFrame(() => { raf = 0; read() })
    }
    doc.addEventListener('scroll', onScroll, { passive: true, capture: true })
    return () => {
      doc.removeEventListener('scroll', onScroll, true)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [anchor?.token, bookId, epubChapterId, epubHref, epubReady, epubScroll, onUserNavigate])

  React.useEffect(() => {
    if (!epubPaged) return
    const frame = epubFrameRef.current
    if (!readyEpubDocument(frame)) return
    const doc = frame?.contentDocument
    if (!doc) return
    let accumulated = 0
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (!event.deltaY) return
      event.preventDefault()
      if ((accumulated > 0) !== (event.deltaY > 0)) accumulated = 0
      accumulated += event.deltaY
      if (Math.abs(accumulated) < EPUB_WHEEL_THRESHOLD) return
      const direction = accumulated > 0 ? 1 : -1
      accumulated = 0
      goEpubPageRef.current(direction)
    }
    doc.addEventListener('wheel', onWheel, { passive: false })
    return () => doc.removeEventListener('wheel', onWheel)
  }, [epubHref, epubPaged, epubPage, epubReady, layout])

  React.useEffect(() => {
    if (!epubPaged) return
    const frame = epubFrameRef.current
    if (!readyEpubDocument(frame)) return
    const doc = frame?.contentDocument
    if (!doc) return
    let animationFrame = 0
    const sync = () => {
      animationFrame = 0
      if (!epubMeasuredRef.current) return
      const stride = epubStrideRef.current
      if (stride <= 0) return
      const page = clampPageIndex(Math.round(doc.documentElement.scrollLeft / stride), epubPageCountRef.current)
      if (page === epubPageRef.current) return
      epubPageRef.current = page
      setEpubPage(page)
      const total = epubTotalRef.current
      const bounds = pageBounds(page, layout, total)
      setEpubBounds(bounds.start, bounds.end, total); onUserNavigate?.()
    }
    const onScroll = () => {
      if (animationFrame) return
      animationFrame = requestAnimationFrame(sync)
    }
    doc.addEventListener('scroll', onScroll, { passive: true, capture: true })
    return () => {
      doc.removeEventListener('scroll', onScroll, true)
      if (animationFrame) cancelAnimationFrame(animationFrame)
    }
  }, [epubHref, epubPaged, epubReady, layout, onUserNavigate])

  React.useEffect(() => () => {
    const doc = epubFrameRef.current?.contentDocument; if (doc) removeEpubPagingStyle(doc)
  }, [epubFrameRef])

  return {
    epubReady, epubFrameRef, epubMeasured, epubError, epubRetryKey, retryEpub,
    epubPage,
    epubPageCount,
    epubPageInput,
    setEpubPageInput,
    epubPageStart,
    epubPageEnd,
    epubPageTotal,
    epubScrollFraction,
    onEpubLoad,
    goEpubChapter,
    goEpubPage,
    goToEpubPage,
  }
}
