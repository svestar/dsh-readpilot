import { React } from '../../runtime.ts'
import {
  chapterFractionPercent,
  columnsFor,
  epubPagedFraction,
  pdfPagePercent,
  progressPercent,
  scrollFraction,
} from './paging.ts'
import type { PageLayout, ReaderMode } from './paging.ts'
import type { TextPager } from './use-text-pager.ts'
import { useBackgroundGate } from '../companion/background-gate.ts'
import { useVisibleBlocks } from './use-visible-blocks.ts'
import type { BookFormat } from '../../../shared/book-format.ts'
import type { CallRpc, Screen, Selection, Visual } from '../../lib/types.ts'

/** 连续滚动时最多每 120ms 写一次进度，停止滚动后由尾部定时器落定最新值。 */
const SCROLL_FRACTION_THROTTLE_MS = 120

/** 滚动容器的章节内比例；随滚动更新，章节、模式或挂载节点变化时重置。 */
export function useScrollFraction(
  containerRef: { current: HTMLElement | null },
  enabled: boolean,
  scopeKey: string,
  onUserScroll?: () => void,
): number {
  const [fraction, setFraction] = React.useState(0)
  const committedRef = React.useRef(0)
  React.useEffect(() => {
    if (!enabled) {
      committedRef.current = 0
      setFraction(0)
      return
    }
    const view = typeof window !== 'undefined' ? window : null
    let last = Number.NaN
    let pending: number | null = null
    let lastCommitAt = Number.NEGATIVE_INFINITY
    let trailing = 0
    const clearTrailing = () => {
      if (!trailing) return
      view?.clearTimeout(trailing)
      trailing = 0
    }
    const commit = (value: number, keepTimer = false) => {
      pending = null
      if (!keepTimer) clearTrailing()
      committedRef.current = value
      lastCommitAt = Date.now()
      setFraction(value)
    }
    const flushPending = () => {
      trailing = 0
      if (pending === null) return
      const value = pending
      pending = null
      if (value !== committedRef.current) commit(value, true)
    }
    const read = (immediate: boolean) => {
      const node = containerRef.current
      if (!node) return
      const next = scrollFraction(node.scrollTop, node.scrollHeight, node.clientHeight)
      // 滚动事件按帧合并；值未变时跳过，连续变化按间隔节流，避免每帧重渲染正文。
      if (next === last) return
      last = next
      if (next === committedRef.current) {
        pending = null
        clearTrailing()
        return
      }
      if (immediate) {
        commit(next)
        return
      }
      const elapsed = Date.now() - lastCommitAt
      if (!trailing && elapsed >= SCROLL_FRACTION_THROTTLE_MS) {
        commit(next)
        return
      }
      pending = next
      if (!trailing && view) {
        trailing = view.setTimeout(flushPending, Math.max(0, SCROLL_FRACTION_THROTTLE_MS - elapsed))
      }
    }
    read(true)
    const node = containerRef.current
    if (!node) return
    let frame = 0
    const schedule = (immediate: boolean) => {
      if (frame) return
      if (typeof requestAnimationFrame === 'function') {
        frame = requestAnimationFrame(() => {
          frame = 0
          read(immediate)
        })
        return
      }
      read(immediate)
    }
    const onScroll = () => { onUserScroll?.(); schedule(false) }
    const onResize = () => schedule(true)
    node.addEventListener('scroll', onScroll, { passive: true })
    view?.addEventListener('resize', onResize)
    // 容器或内容尺寸变化（含图片加载）也会改变 scrollHeight，需立即重算当前进度。
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(onResize)
      observer.observe(node)
      if (node.firstElementChild) observer.observe(node.firstElementChild)
    }
    return () => {
      node.removeEventListener('scroll', onScroll)
      view?.removeEventListener('resize', onResize)
      observer?.disconnect()
      clearTrailing()
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
    }
  }, [containerRef, enabled, scopeKey, onUserScroll])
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
  epubMeasured: boolean
  epubScrollFraction: number
  selection: Selection | null
  activeSessionId: string | null
  contentRef: { current: HTMLElement | null }
  progressSkipRef: { current: boolean }
  progressPaused?: boolean
  /** 进度章节无法对应后锁住自动保存，避免静默覆盖旧进度；用户实际阅读或设置变化时解锁。 */
  progressLocked?: { current: boolean }
  onProgressUnlock?: () => void
  onUserNavigate?: () => void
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
  epubMeasured,
  epubScrollFraction,
  selection,
  activeSessionId,
  contentRef,
  progressSkipRef,
  progressPaused = false,
  progressLocked,
  onProgressUnlock,
  onUserNavigate,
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
  const onUserScroll = React.useCallback(() => { onUserNavigate?.(); if (progressLocked?.current) onProgressUnlock?.() }, [onProgressUnlock, onUserNavigate, progressLocked])
  const scrollValue = useScrollFraction(contentRef, textScroll, scrollKey, onUserScroll)
  const epubPaged = screen.kind === 'book' && format === 'epub' && !reflowMode && effectiveMode !== 'scroll'
  const chapterFraction = screen.kind !== 'book'
    ? 0
    : format === 'pdf' && !reflowMode
      ? 0
      : format === 'epub' && !reflowMode
        ? effectiveMode === 'scroll' ? epubScrollFraction : epubPagedFraction(epubPage, epubPageCount, epubMeasured)
        : textScroll ? scrollValue : textPager.chapterFraction

  const readingPercent = screen.kind !== 'book'
    ? 0
    : format === 'pdf' && !reflowMode
      ? pdfPagePercent(pdfVisualPage, pdfPageCount)
      : epubPaged
        ? chapterFractionPercent(toc, chapterIndex, chapterFraction)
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

  const restoreStateKey = screen.kind === 'book'
    ? `${screen.detail.book.id}\u0000${activeChapterId}\u0000${visual?.kind === 'pdf' ? visual.page : 0}\u0000${epubPage}`
    : ''
  const skipBaselineRef = React.useRef<{ bookId: string; key: string } | null>(null)
  const pdfUnmeasured = format === 'pdf' && !reflowMode && pdfPageCount <= 0
  React.useEffect(() => {
    if (screen.kind !== 'book' || !activeChapterId) {
      // 离开阅读器或章节未就绪时清掉旧恢复基线与跳过标记，避免下一本书被旧基线误判为用户导航。
      skipBaselineRef.current = null
      if (screen.kind !== 'book') progressSkipRef.current = false
      return
    }
    // 测量/布局（如 EPUB 页数就绪）带来的比例变化不是用户阅读，只有真实导航或设置动作会解锁。
    if (progressLocked?.current || progressPaused) return
    if (progressSkipRef.current) {
      const bookId = screen.detail.book.id
      const baseline = skipBaselineRef.current
      if (baseline === null || baseline.bookId !== bookId) {
        // 跳过标记与恢复键、书绑定；换书重新武装恢复时重新记录基线。
        skipBaselineRef.current = { bookId, key: restoreStateKey }
      } else if (baseline.key !== restoreStateKey) {
        // 跳过标记只对首次恢复位置生效；等待页数期间用户导航改变了位置就立即失效。
        progressSkipRef.current = false
        skipBaselineRef.current = null
      }
    } else {
      skipBaselineRef.current = null
    }
    // PDF 页数未就绪时百分比无意义，等待页数到达再写；不提前消耗恢复跳过标记。
    if (pdfUnmeasured) return
    if (progressSkipRef.current) {
      progressSkipRef.current = false
      skipBaselineRef.current = null
      return
    }
    // 尚未测量时页码只有占位 1 页，不能把章末 100% 写回宿主。
    if (epubPaged && !epubMeasured) return
    const chapterTitle = toc.find(item => item.id === activeChapterId)?.title ?? screen.content.title
    const timer = window.setTimeout(() => {
      void call('progress', {
        bookId: screen.detail.book.id,
        chapterId: activeChapterId,
        chapterTitle,
        chapterFraction: Math.round(chapterFraction * 1000) / 1000,
        percent: progressPercent(readingPercent, format === 'pdf' && !reflowMode),
      }).catch(() => {})
    }, 350)
    return () => window.clearTimeout(timer)
  }, [activeChapterId, chapterFraction, epubMeasured, epubPaged, pdfUnmeasured, progressPaused, progressLocked, readingPercent, restoreStateKey, screen, toc, call])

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
