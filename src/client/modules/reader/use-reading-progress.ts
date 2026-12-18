import { React } from '../../runtime.ts'
import {
  chapterFractionPercent,
  chapterPercent,
  columnsFor,
  pageFraction,
  pdfPagePercent,
  scrollFraction,
} from './paging.ts'
import type { PageLayout, ReaderMode } from './paging.ts'
import type { TextPager } from './use-text-pager.ts'
import { useBackgroundGate } from '../companion/background-gate.ts'
import { useVisibleBlocks } from './use-visible-blocks.ts'
import type { BookFormat } from '../../../shared/book-format.ts'
import type { CallRpc, Screen, Selection, Visual } from '../../lib/types.ts'

/** 滚动容器的章节内比例；随滚动更新，章节、模式或挂载节点变化时重置。 */
export function useScrollFraction(
  containerRef: { current: HTMLElement | null },
  enabled: boolean,
  scopeKey: string,
): number {
  const [fraction, setFraction] = React.useState(0)
  React.useEffect(() => {
    if (!enabled) {
      setFraction(0)
      return
    }
    let last = Number.NaN
    const read = () => {
      const node = containerRef.current
      if (!node) return
      const next = scrollFraction(node.scrollTop, node.scrollHeight, node.clientHeight)
      // 滚动事件按帧合并；值未变时不写状态，避免滚动带动正文重渲染。
      if (next === last) return
      last = next
      setFraction(next)
    }
    read()
    const node = containerRef.current
    if (!node) return
    let frame = 0
    const schedule = () => {
      if (frame) return
      if (typeof requestAnimationFrame === 'function') {
        frame = requestAnimationFrame(() => {
          frame = 0
          read()
        })
        return
      }
      read()
    }
    node.addEventListener('scroll', schedule, { passive: true })
    const view = typeof window !== 'undefined' ? window : null
    view?.addEventListener('resize', schedule)
    // 容器或内容尺寸变化（含图片加载）也会改变 scrollHeight，需重算当前进度。
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(schedule)
      observer.observe(node)
      if (node.firstElementChild) observer.observe(node.firstElementChild)
    }
    return () => {
      node.removeEventListener('scroll', schedule)
      view?.removeEventListener('resize', schedule)
      observer?.disconnect()
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
    }
  }, [containerRef, enabled, scopeKey])
  return enabled ? fraction : 0
}

interface ReadingProgressOptions {
  call: CallRpc
  screen: Screen
  activeChapterId: string
  chapterIndex: number
  chapterTotal: number
  effectiveMode: ReaderMode
  format: BookFormat | null
  reflowMode: boolean
  textPager: TextPager
  visual: Visual | null
  pdfPageCount: number
  epubPage: number
  epubPageCount: number
  epubScrollFraction: number
  selection: Selection | null
  activeSessionId: string | null
  contentRef: { current: HTMLElement | null }
  progressSkipRef: { current: boolean }
  progressPaused?: boolean
}

/** Reading position, percentage and the Host companion-context/progress writes. */
export function useReadingProgress({
  call,
  screen,
  activeChapterId,
  chapterIndex,
  chapterTotal,
  effectiveMode,
  format,
  reflowMode,
  textPager,
  visual,
  pdfPageCount,
  epubPage,
  epubPageCount,
  epubScrollFraction,
  selection,
  activeSessionId,
  contentRef,
  progressSkipRef,
  progressPaused = false,
}: ReadingProgressOptions) {
  const visibleBlocks = useVisibleBlocks({
    containerRef: contentRef,
    scopeKey: screen.kind === 'book' ? `${screen.detail.book.id}\u0000${activeChapterId}` : '',
    enabled: screen.kind === 'book' && !screen.detail.scanOnly && visual === null,
    paged: effectiveMode === 'paged',
    layoutReady: textPager.layoutReady,
    pageStart: textPager.pageStart,
    pageEnd: textPager.pageEnd,
  })
  const toc = screen.kind === 'book' ? screen.detail.toc : []
  const activeChapterIndex = toc.findIndex(item => item.id === activeChapterId)
  const pdfVisualPage = visual?.kind === 'pdf' ? visual.page : 1
  const textScroll = screen.kind === 'book' && visual === null && effectiveMode === 'scroll'
  const scrollKey = screen.kind === 'book' ? `${screen.detail.book.id}\u0000${activeChapterId}` : ''
  const scrollValue = useScrollFraction(contentRef, textScroll, scrollKey)
  const chapterFraction = screen.kind !== 'book'
    ? 0
    : format === 'pdf' && !reflowMode
      ? 0
      : format === 'epub' && !reflowMode
        ? effectiveMode === 'scroll' ? epubScrollFraction : pageFraction(epubPage, epubPageCount)
        : textScroll ? scrollValue : textPager.chapterFraction

  const readingPercent = screen.kind !== 'book'
    ? 0
    : format === 'pdf' && !reflowMode
      ? pdfPagePercent(pdfVisualPage, pdfPageCount || toc.length || 1)
      : format === 'epub' && !reflowMode && effectiveMode !== 'scroll'
        ? chapterPercent(toc, chapterIndex, epubPage, epubPageCount)
        : chapterFractionPercent(
          toc,
          activeChapterIndex >= 0 ? activeChapterIndex : chapterIndex,
          chapterFraction,
        )

  const readingView = React.useMemo(() => {
    if (screen.kind !== 'book') return null
    const view: Record<string, unknown> = {
      mode: effectiveMode,
      chapterIndex: activeChapterIndex >= 0 ? activeChapterIndex : chapterIndex,
      chapterTotal,
    }
    if (effectiveMode === 'paged') {
      if (format === 'pdf' && !reflowMode && visual?.kind === 'pdf') {
        view.pageStart = pdfVisualPage
        view.pageEnd = pdfVisualPage
        if (pdfPageCount > 0) view.pageTotal = pdfPageCount
      } else if (format === 'epub' && !reflowMode) {
        view.pageStart = epubPage + 1
        view.pageEnd = epubPage + 1
        if (epubPageCount > 0) view.pageTotal = epubPageCount
      } else {
        view.pageStart = textPager.pageStart
        view.pageEnd = textPager.pageEnd
        view.pageTotal = textPager.pageTotal
      }
    }
    if (visibleBlocks.length > 0) {
      view.chapterId = activeChapterId
      view.visibleBlocks = [...visibleBlocks]
    }
    if (selection?.text) {
      view.selection = selection.text.slice(0, 4000)
      if (Number.isInteger(selection.blockIndex)) view.selectionBlockIndex = selection.blockIndex
      if (Number.isInteger(selection.offset)) view.selectionOffset = selection.offset
    }
    return view
  }, [
    activeChapterId,
    activeChapterIndex,
    chapterIndex,
    chapterTotal,
    effectiveMode,
    epubPage,
    epubPageCount,
    format,
    pdfPageCount,
    pdfVisualPage,
    reflowMode,
    selection?.blockIndex,
    selection?.offset,
    selection?.text,
    textPager.pageEnd,
    textPager.pageStart,
    textPager.pageTotal,
    visibleBlocks,
    visual?.kind,
  ])
  const readingViewKey = JSON.stringify(readingView)

  // 阅读上下文只喂 Agent，与首屏无关：首屏渲染完成且面板可见后才写，恢复可见时补写最新视图。
  const gate = useBackgroundGate(screen.kind === 'book' ? screen.detail.book.id : null)

  React.useEffect(() => {
    if (!gate || screen.kind !== 'book' || !activeSessionId || !readingView || progressPaused) return
    void call('companionContext', {
      sessionId: activeSessionId,
      bookId: screen.detail.book.id,
      title: screen.detail.book.title,
      chapter: screen.content.title,
      view: readingView,
    }).catch(() => {})
  }, [activeSessionId, gate, progressPaused, readingViewKey, screen, call])

  React.useEffect(() => {
    if (screen.kind !== 'book' || !activeChapterId || progressPaused) return
    if (progressSkipRef.current) {
      progressSkipRef.current = false
      return
    }
    const chapterTitle = toc.find(item => item.id === activeChapterId)?.title ?? screen.content.title
    const timer = window.setTimeout(() => {
      void call('progress', {
        bookId: screen.detail.book.id,
        chapterId: activeChapterId,
        chapterTitle,
        chapterFraction: Math.round(chapterFraction * 1000) / 1000,
        percent: Math.round(readingPercent * 10) / 10,
      }).catch(() => {})
    }, 350)
    return () => window.clearTimeout(timer)
  }, [activeChapterId, chapterFraction, progressPaused, readingPercent, screen, toc, call])

  return {
    activeChapterIndex,
    pdfVisualPage,
    chapterFraction,
    readingPercent,
    readingView,
    readingViewKey,
  }
}

/** Kept close to the progress math so the PDF page span matches the pager. */
export function visiblePdfPageEnd(page: number, layout: PageLayout, pageCount: number): number {
  return Math.min(page + columnsFor(layout) - 1, pageCount || page)
}
