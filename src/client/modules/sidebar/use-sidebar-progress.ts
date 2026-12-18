import { React } from '../../runtime.ts'
import { chapterFractionPercent, epubPagedFraction, pdfPagePercent } from '../reader/paging.ts'
import { publishProgressSync } from '../reader/progress-sync.ts'
import { useVisibleBlocks } from '../reader/use-visible-blocks.ts'
import { clearSidebarProgressIntent } from './navigation.ts'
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
}: SidebarProgressOptions) {
  const writeTokenRef = React.useRef(0)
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
      ? pdfPagePercent(visual.page, pdfPageCount || screen.detail.toc.length || 1)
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

  React.useEffect(() => {
    if (screen.kind !== 'book' || !activeChapterId || epubUnmeasured) return
    const intent = progressIntentRef.current
    if (!intent.pending) return
    const bookId = screen.detail.book.id
    if (intent.bookId !== undefined && intent.bookId !== bookId) {
      clearSidebarProgressIntent(intent)
      return
    }
    intent.bookId = bookId
    const intentToken = intent.token
    const chapterTitle = screen.detail.toc.find((item: any) => item.id === activeChapterId)?.title ?? screen.content.title
    const fraction = Math.round(chapterFraction * 1000) / 1000
    const percent = Math.round(readingPercent * 10) / 10
    const writeToken = ++writeTokenRef.current
    const timer = window.setTimeout(() => {
      const current = progressIntentRef.current
      if (writeTokenRef.current !== writeToken || !current.pending
        || current.token !== intentToken || current.bookId !== bookId) return
      clearSidebarProgressIntent(current)
      void call('progress', {
        bookId,
        chapterId: activeChapterId,
        chapterTitle,
        chapterFraction: fraction,
        percent,
      }).then(() => publishProgressSync({
        bookId,
        chapterId: activeChapterId,
        chapterFraction: fraction,
        origin: 'sidebar',
      })).catch(() => {})
    }, SIDEBAR_PROGRESS_DEBOUNCE)
    return () => {
      window.clearTimeout(timer)
      if (writeTokenRef.current === writeToken) writeTokenRef.current += 1
    }
  }, [activeChapterId, chapterFraction, epubUnmeasured, readingPercent, screen, call, progressIntentRef])

  return {
    chapterIndex,
    chapterTotal,
    chapterFraction,
    readingPercent,
    readingView,
  }
}
