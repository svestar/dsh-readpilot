import { React } from '../../runtime.ts'
import { chapterFractionPercent, epubPagedFraction, pdfPagePercent, progressPercent } from '../reader/paging.ts'
import { publishProgressSync } from '../reader/progress-sync.ts'
import { useVisibleBlocks } from '../reader/use-visible-blocks.ts'
import { clearSidebarProgressIntent, markSidebarProgressIntent, sidebarEpubTurnTarget, sidebarWheelTarget, wheelTurnDirection } from './navigation.ts'
import type { SidebarProgressIntent } from './navigation.ts'
import type { CallRpc, Screen, Visual } from '../../lib/types.ts'
import type { TextPager } from '../reader/use-text-pager.ts'

const SIDEBAR_PROGRESS_DEBOUNCE = 400

interface SidebarProgressOptions {
  call: CallRpc
  screen: Screen
  mode: 'text' | 'original'
  textPager: TextPager
  visual: Visual | null
  pdfPageCount: number
  epubPage: number
  epubPageCount: number
  epubMeasured: boolean
  sessionId?: string
  activeChapterId: string | null
  contentRef: { current: HTMLDivElement | null }
  /** 用户导航的待写意图；被动打开与布局落定都不得回写主阅读器的位置。 */
  progressIntentRef: { current: SidebarProgressIntent }
  epubFrameRef?: { current: HTMLIFrameElement | null }
  epubReady?: number
}

export function useSidebarProgress({
  call,
  screen,
  mode,
  textPager,
  visual,
  pdfPageCount,
  epubPage,
  epubPageCount,
  epubMeasured,
  sessionId,
  activeChapterId,
  contentRef,
  progressIntentRef,
  epubFrameRef,
  epubReady,
}: SidebarProgressOptions) {
  const writeTokenRef = React.useRef(0)
  const writeInFlightRef = React.useRef(0)
  const renderedBookRef = React.useRef<string | null>(null)
  const wheelRef = React.useRef({ text: { accumulated: 0 }, pdf: { accumulated: 0 } })
  const wheelScopeRef = React.useRef('')
  const bookScope = screen.kind === 'book' ? `${screen.detail.book.id}:${screen.content.chapterId}` : ''
  const wheelScope = `${bookScope}:${mode}:${visual?.kind ?? ''}:${visual?.kind === 'pdf' ? pdfPageCount : ''}`
  if (wheelScopeRef.current !== wheelScope) {
    wheelScopeRef.current = wheelScope
    wheelRef.current.text.accumulated = 0
    wheelRef.current.pdf.accumulated = 0
  }
  const detailPageCount = screen.kind === 'book' ? screen.detail.pageCount ?? 0 : 0
  const onSidebarWheel = (event: any) => {
    const target = sidebarWheelTarget({
      event, screen, mode, visual, textPager, pageCount: pdfPageCount || detailPageCount, wheels: wheelRef.current,
    })
    if (target) markSidebarProgressIntent(progressIntentRef.current, target)
  }
  const visibleBlocks = useVisibleBlocks({
    containerRef: contentRef,
    scopeKey: screen.kind === 'book' ? `${screen.detail.book.id}\u0000${activeChapterId ?? ''}` : '',
    enabled: mode === 'text',
    paged: true,
    layoutReady: textPager.layoutReady,
    pageStart: textPager.pageStart,
    pageEnd: textPager.pageEnd,
  })
  const chapterIndex = screen.kind === 'book'
    ? screen.detail.toc.findIndex((item: any) => item.id === screen.content.chapterId)
    : -1
  const chapterTotal = screen.kind === 'book' ? screen.detail.toc.length : 0

  const activeChapterIndex = screen.kind === 'book'
    ? screen.detail.toc.findIndex((item: any) => item.id === activeChapterId)
    : -1
  const epubFraction = epubPagedFraction(epubPage, epubPageCount, epubMeasured)
  const chapterFraction = screen.kind !== 'book'
    ? 0
    : mode === 'text'
      ? textPager.chapterFraction
      : visual?.kind === 'epub'
        ? epubFraction
        : 0
  const readingPercent = screen.kind !== 'book'
    ? 0
    : screen.detail.book.format === 'pdf' && mode === 'original' && visual?.kind === 'pdf'
      ? pdfPagePercent(visual.page, pdfPageCount)
      : chapterFractionPercent(
        screen.detail.toc,
        activeChapterIndex >= 0 ? activeChapterIndex : chapterIndex,
        mode === 'text' ? textPager.chapterFraction : epubFraction,
      )

  const readingView = React.useMemo(() => {
    if (screen.kind !== 'book') return null
    const view: Record<string, unknown> = { mode: 'paged', chapterIndex, chapterTotal }
    if (mode === 'text') {
      view.pageStart = textPager.pageStart
      view.pageEnd = textPager.pageEnd
      view.pageTotal = textPager.pageTotal
      if (activeChapterId && visibleBlocks.length > 0) {
        view.chapterId = activeChapterId
        view.visibleBlocks = [...visibleBlocks]
      }
    } else if (visual?.kind === 'pdf') {
      view.pageStart = visual.page
      view.pageEnd = visual.page
      if (pdfPageCount > 0) view.pageTotal = pdfPageCount
    } else {
      view.pageStart = epubPage + 1
      view.pageEnd = epubPage + 1
      if (epubPageCount > 0) view.pageTotal = epubPageCount
    }
    return view
  }, [activeChapterId, chapterIndex, chapterTotal, epubPage, epubPageCount, mode, pdfPageCount, screen, textPager.pageEnd, textPager.pageStart, textPager.pageTotal, visibleBlocks, visual])
  const readingViewKey = JSON.stringify(readingView)

  React.useEffect(() => {
    if (screen.kind !== 'book' || !activeChapterId || !sessionId || !readingView) return
    const chapterTitle = screen.detail.toc.find((item: any) => item.id === activeChapterId)?.title ?? screen.content.title
    void call('companionContext', {
      sessionId,
      bookId: screen.detail.book.id,
      title: screen.detail.book.title,
      chapter: chapterTitle,
      view: readingView,
    }).catch(() => {})
  }, [activeChapterId, call, readingViewKey, screen, sessionId])

  const epubUnmeasured = screen.kind === 'book'
    && mode === 'original'
    && screen.detail.book.format === 'epub'
    && !epubMeasured
  const pdfOriginal = screen.kind === 'book'
    && screen.detail.book.format === 'pdf'
    && mode === 'original'
    && visual?.kind === 'pdf'
  const pdfUnmeasured = pdfOriginal && pdfPageCount <= 0

  React.useEffect(() => {
    const currentBookId = screen.kind === 'book' ? screen.detail.book.id : null
    const previousBookId = renderedBookRef.current
    renderedBookRef.current = currentBookId
    const intent = progressIntentRef.current
    if (intent.pending && intent.target
      && previousBookId !== currentBookId && intent.target.bookId !== currentBookId) {
      // 离开已渲染书且目标未到达：明确丢弃旧意图，避免写到新书或滞留。
      clearSidebarProgressIntent(intent)
      return
    }
    if (screen.kind !== 'book' || !activeChapterId || epubUnmeasured || pdfUnmeasured || !intent.pending) return
    const bookId = screen.detail.book.id
    if (!intent.target) intent.target = { bookId, chapterId: activeChapterId }
    const target = intent.target
    // 页数到达后实际页数可能小于先前待跳目标：夹到实际末页，待视图落位后再把章节对齐到该页。
    if (target.bookId !== bookId) return
    if (target.page !== undefined && pdfPageCount > 0 && target.page > pdfPageCount) target.page = pdfPageCount
    if (target.page !== undefined && !(visual?.kind === 'pdf' && visual.page === target.page)) return
    if (target.page !== undefined && activeChapterId) target.chapterId = activeChapterId
    if (target.chapterId !== activeChapterId) return
    if (target.chapterFraction !== undefined
      && Math.abs(chapterFraction - target.chapterFraction) > 1e-6) return
    const intentToken = intent.token
    if (writeInFlightRef.current === intentToken) return
    const chapterTitle = screen.detail.toc.find((item: any) => item.id === activeChapterId)?.title ?? screen.content.title
    const fraction = Math.round(chapterFraction * 1000) / 1000
    const percent = progressPercent(readingPercent, pdfOriginal)
    const writeToken = ++writeTokenRef.current
    const timer = window.setTimeout(() => {
      const current = progressIntentRef.current
      if (writeTokenRef.current !== writeToken || !current.pending
        || current.token !== intentToken || current.target?.bookId !== bookId
        || current.target?.chapterId !== activeChapterId) return
      writeInFlightRef.current = intentToken
      void call('progress', {
        bookId,
        chapterId: activeChapterId,
        chapterTitle,
        chapterFraction: fraction,
        percent,
      }).then(() => {
        if (writeInFlightRef.current === intentToken) writeInFlightRef.current = 0
        const latest = progressIntentRef.current
        if (latest.token === intentToken) clearSidebarProgressIntent(latest)
        publishProgressSync({
          bookId,
          chapterId: activeChapterId,
          chapterFraction: fraction,
          origin: 'sidebar',
        })
      }).catch(() => {
        if (writeInFlightRef.current === intentToken) writeInFlightRef.current = 0
        const latest = progressIntentRef.current
        if (latest.pending && latest.token === intentToken) clearSidebarProgressIntent(latest)
      })
    }, SIDEBAR_PROGRESS_DEBOUNCE)
    return () => {
      window.clearTimeout(timer)
      if (writeTokenRef.current === writeToken) writeTokenRef.current += 1
    }
  }, [activeChapterId, chapterFraction, epubUnmeasured, pdfOriginal, pdfUnmeasured, readingPercent, screen, call, progressIntentRef, visual])

  // 原版 EPUB 的翻页滚轮发生在 iframe 文档里，父文档收不到，只能单独监听。
  const epubSceneRef = React.useRef({ screen, page: epubPage, pageCount: epubPageCount, measured: epubMeasured })
  epubSceneRef.current = { screen, page: epubPage, pageCount: epubPageCount, measured: epubMeasured }
  const epubHref = visual?.kind === 'epub' ? visual.href : null
  React.useEffect(() => {
    if (mode !== 'original' || visual?.kind !== 'epub' || !epubReady) return
    const doc = epubFrameRef?.current?.contentDocument
    if (!doc) return
    const wheel = { accumulated: 0 }
    const onWheel = (event: WheelEvent) => {
      const direction = wheelTurnDirection(wheel, event, true)
      if (!direction) return
      const scene = epubSceneRef.current
      const target = sidebarEpubTurnTarget(scene.screen, scene, direction)
      if (target) markSidebarProgressIntent(progressIntentRef.current, target)
    }
    doc.addEventListener('wheel', onWheel, { capture: true, passive: true })
    return () => doc.removeEventListener('wheel', onWheel, { capture: true })
  }, [epubFrameRef, epubHref, epubPage, epubReady, mode, progressIntentRef, visual?.kind])

  return {
    chapterIndex,
    chapterTotal,
    chapterFraction,
    readingPercent,
    readingView,
    onSidebarWheel,
  }
}
