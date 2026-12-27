import { React } from '../../runtime.ts'
import { activePdfChapterId, blockIndexAtOffset, blockJumpFraction, messageOf, normalizeFontSize, reflowEnabledFor } from '../../lib/helpers.ts'
import { usePageWidth } from './use-page-width.ts'
import { useTextPager } from './use-text-pager.ts'
import { useVisual } from './use-visual.ts'
import { useReadingProgress } from './use-reading-progress.ts'
import { clearUnresolvedScreen, openProgressTarget, pdfPageFromProgress, pdfVisual, setReaderPdfPageRestore, visualForChapter, visualForItem } from './screen.ts'
import { buildReaderResource } from './resource.ts'
import { forgetTranslationEnabled } from '../translation/session-state.ts'
import type { ReaderPreferences } from './use-reader-preferences.ts'
import { anchorFractionOf, scrollOffset, type ReadingAnchor } from './paging.ts'
import type { CallRpc, ClientBook, PendingScroll, Screen, Selection, SelectChapter, TextFn } from '../../lib/types.ts'
import type { ReaderJumpTarget } from '../../../shared/jump-url.ts'
import type { StateSetter } from '../../runtime.ts'

interface ReaderViewOptions {
  call: CallRpc
  t: TextFn
  runtime: any
  screen: Screen
  setScreen: (next: Screen | ((previous: Screen) => Screen)) => void
  setBusy: (value: boolean) => void
  setError: (value: string) => void
  refresh: () => Promise<void>
  prefs: ReaderPreferences
  selection: Selection | null
  setSelection: StateSetter<Selection | null>
  setChatOpen: (value: boolean) => void
  setChatError: (value: string) => void
  activeSessionId: string | null
  progressPaused?: boolean
}

/** Screen navigation, visual/text pagers and the reading position for the panel. */
export function useReaderView({
  call,
  t, runtime, screen, setScreen, setBusy, setError, refresh, prefs,
  selection, setSelection, setChatOpen, setChatError, activeSessionId, progressPaused = false,
}: ReaderViewOptions) {
  const { readingMode, reflowBooks, setReadingMode, reflowMode, reflowModeRef, setBookReflow,
    pageLayout, setPageLayout, fontSize, setFontSize, palette, isTextFormat, textLayout,
    effectiveMode, format, supportedFormat } = prefs
  const [readingAnchor, setReadingAnchor] = React.useState<ReadingAnchor | null>(null)
  const anchorTokenRef = React.useRef(0); const navigationTokenRef = React.useRef(0)
  const chapterTokenRef = React.useRef(0); const openTokenRef = React.useRef(0); const progressLockedRef = React.useRef(screen.kind === 'book' && openProgressTarget(screen.detail).unresolved); const bumpNavigation = React.useCallback(() => { navigationTokenRef.current += 1 }, [])
  // 响应返回时按最新 screen 判断书籍，避免回调闭包里的旧 screen。
  const screenRef = React.useRef(screen); screenRef.current = screen
  // 面板重挂时先按已存进度还原位置，再让进度写回，避免章首位置覆盖已存进度。
  const progressSkipRef = React.useRef(screen.kind === 'book'); const scrollAnchorAppliedRef = React.useRef(0)
  const pendingScrollRef = React.useRef<PendingScroll | null>(null); const unlockProgress = React.useCallback((keepSkip = false) => { progressLockedRef.current = false; if (!keepSkip) progressSkipRef.current = false; prefs.setProgressWarning(''); setScreen(clearUnresolvedScreen) }, [prefs.setProgressWarning, setScreen]); const acceptHostProgress = React.useCallback((bookId: string) => { const current = screenRef.current; if (current.kind !== 'book' || current.detail.book.id !== bookId) return; unlockProgress(true) }, [unlockProgress])
  const clearProgressWarning = prefs.setProgressWarning
  const recordUserNavigation = React.useCallback(() => {
    bumpNavigation()
    const current = screenRef.current
    if (progressLockedRef.current && current.kind === 'book' && current.detail.progress?.chapterUnresolved) unlockProgress()
  }, [bumpNavigation, unlockProgress])
  const contentRef = React.useRef<HTMLDivElement | null>(null)
  const selectChapterRef = React.useRef<SelectChapter>(async () => false)
  const selectChapterBridge = React.useCallback<SelectChapter>((...args) => selectChapterRef.current(...args), [])

  const visualApi = useVisual({
    call,
    t,
    screen,
    palette,
    setSelection,
    selectChapter: selectChapterBridge,
    readingMode: effectiveMode,
    layout: pageLayout,
    anchor: readingAnchor,
    onUserNavigate: recordUserNavigation,
  })
  const visual = visualApi.visual; const setVisual = visualApi.setVisual

  const textPageWidth = usePageWidth({ enabled: isTextFormat, containerRef: contentRef })
  const textPager = useTextPager({
    enabled: isTextFormat && effectiveMode === 'paged',
    layout: textLayout,
    screen,
    fontSize,
    pageWidth: textPageWidth,
    anchor: readingAnchor,
    selectChapter: selectChapterBridge,
    onUserNavigate: recordUserNavigation,
  })

  const activeChapterId = screen.kind === 'book'
    ? (visual?.kind === 'pdf'
      ? activePdfChapterId(screen, visual.page, screen.content.chapterId)
      : screen.content.chapterId)
    : ''
  const toc = screen.kind === 'book' ? screen.detail.toc : []
  const chapterIndex = screen.kind === 'book' ? toc.findIndex(item => item.id === screen.content.chapterId) : -1; const chapterTotal = toc.length

  const progress = useReadingProgress({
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
    pdfPageCount: visualApi.pdfPageCount,
    epubPage: visualApi.epubPage, epubPageCount: visualApi.epubPageCount, epubMeasured: visualApi.epubMeasured,
    epubScrollFraction: visualApi.epubScrollFraction,
    selection,
    activeSessionId,
    contentRef,
    progressSkipRef, progressPaused: progressPaused || progressLockedRef.current, progressLocked: progressLockedRef,
    onProgressUnlock: unlockProgress, onUserNavigate: recordUserNavigation,
  })

  const selectChapter = React.useCallback<SelectChapter>(async (bookId, chapterId, target) => {
    const startingProtected = progressLockedRef.current
    const nextGeneration = chapterTokenRef.current + 1
    chapterTokenRef.current = nextGeneration
    if (startingProtected) {
      progressSkipRef.current = true
    } else {
      bumpNavigation()
      unlockProgress()
    }
    setSelection(null)
    setBusy(true)
    pendingScrollRef.current = null
    try {
      const content = await call('chapter', { bookId, chapterId })
      if (nextGeneration !== chapterTokenRef.current) return false
      const current = screenRef.current
      if (current.kind !== 'book' || current.detail.book.id !== bookId) return false
      if (contentRef.current) contentRef.current.scrollTop = 0
      pendingScrollRef.current = target ? {
        chapterId: content.chapterId,
        blockIndex: Number.isInteger(target.blockIndex) ? target.blockIndex! : blockIndexAtOffset(content.blocks, target.offset ?? 0),
        blockOffset: Number.isInteger(target.blockOffset) && target.blockOffset! >= 0 ? target.blockOffset! : null,
        flash: Boolean(target.flash),
      } : null
      setScreen(previous => previous.kind === 'book' && previous.detail.book.id === bookId
        ? { ...previous, detail: { ...previous.detail, progress: { chapterId, chapterTitle: content.title } }, content }
        : previous)
      setVisual(visualForChapter(current.detail, chapterId, reflowModeRef.current))
      return true
    } catch (cause) {
      if (nextGeneration !== chapterTokenRef.current) return false
      if (startingProtected) {
        progressLockedRef.current = true
        progressSkipRef.current = true
        prefs.setProgressWarning(t('progressChapterMissing'))
      }
      setError(`${t('loadFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
      return false
    } finally {
      if (nextGeneration === chapterTokenRef.current) setBusy(false)
    }
  }, [bumpNavigation, call, reflowModeRef, setBusy, setError, setScreen, setSelection, setVisual, t, unlockProgress])
  selectChapterRef.current = selectChapter

  React.useEffect(() => {
    if (screen.kind !== 'book' || visual) return
    setVisual(visualForChapter(screen.detail, screen.content.chapterId, reflowMode, screen.detail.progress))
  }, [screen, setVisual, visual, reflowMode])

  React.useEffect(() => setReaderPdfPageRestore(screen.kind === 'book' ? screen.detail.book.id : null, setVisual), [screen, setVisual])

  // 切书或卸载时作废未返回的章节与开书请求：迟到响应不得再改页面或全局当前屏缓存。
  React.useEffect(() => () => { chapterTokenRef.current += 1; openTokenRef.current += 1 }, [screen.kind === 'book' ? screen.detail.book.id : ''])

  const openBook = React.useCallback(async (book: ClientBook) => {
    const token = ++openTokenRef.current; bumpNavigation()
    setBusy(true)
    setError('')
    pendingScrollRef.current = null; progressLockedRef.current = false; clearProgressWarning('')
    forgetTranslationEnabled(book.id)
    try {
      const detail = await call('open', { bookId: book.id })
      if (token !== openTokenRef.current) return
      if (!detail.supported) {
        setScreen({ kind: 'unsupported', book: detail.book })
        return
      }
      const opened = openProgressTarget(detail)
      const target = opened.target
      if (!target) {
        setScreen({ kind: 'unsupported', book: detail.book })
        return
      }
      progressLockedRef.current = opened.unresolved; clearProgressWarning(opened.unresolved ? t('progressChapterMissing') : '')
      if (detail.scanOnly) {
        setReadingAnchor(null)
        setVisual(pdfVisual((opened.unresolved ? null : pdfPageFromProgress(detail.progress?.percent, detail.pageCount)) ?? 1))
        setScreen({ kind: 'book', detail, content: {
          chapterId: target.id, title: target.title, blocks: [], locator: `${book.id}:${target.id}:0`,
        } })
        return
      }
      const content = await call('chapter', { bookId: book.id, chapterId: target.id })
      if (token !== openTokenRef.current) return
      if (contentRef.current) contentRef.current.scrollTop = 0
      progressSkipRef.current = true
      setReadingAnchor(typeof opened.fraction === 'number'
        ? { chapterId: target.id, fraction: opened.fraction, token: ++anchorTokenRef.current }
        : null)
      setVisual(visualForItem(detail, target, reflowEnabledFor(
        reflowBooks,
        book.id,
        detail.book.format === 'txt' || detail.book.format === 'md'
          || detail.book.format === 'epub' || detail.book.format === 'pdf'
          ? detail.book.format
          : 'txt',
      )))
      setScreen({ kind: 'book', detail, content })
    } catch (cause) {
      if (token !== openTokenRef.current) return
      setError(`${t('loadFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
    } finally {
      if (token === openTokenRef.current) setBusy(false)
    }
  }, [bumpNavigation, call, clearProgressWarning, reflowBooks, setBusy, setError, setScreen, setVisual, t])

  const makeReadingAnchor = React.useCallback((chapterId?: string, fraction?: number) => {
    const value = fraction ?? anchorFractionOf({
      mode: effectiveMode, text: isTextFormat, textPageCount: textPager.pageCount,
      textFraction: textPager.chapterFraction, scroller: contentRef.current, epub: visual?.kind === 'epub',
      epubMeasured: visualApi.epubMeasured, epubPage: visualApi.epubPage, epubPageCount: visualApi.epubPageCount, epubScrollFraction: visualApi.epubScrollFraction,
    })
    return {
      chapterId: chapterId ?? (screen.kind === 'book' ? screen.content.chapterId : ''),
      fraction: Math.max(0, Math.min(1, value)),
      token: ++anchorTokenRef.current,
    }
  }, [effectiveMode, isTextFormat, screen, textPager.chapterFraction, textPager.pageCount, visual?.kind, visualApi.epubMeasured, visualApi.epubPage, visualApi.epubPageCount, visualApi.epubScrollFraction])
  const changeFlow = React.useCallback((mode: typeof readingMode) => {
    if (mode === readingMode) return
    unlockProgress()
    setReadingAnchor(makeReadingAnchor())
    setReadingMode(mode)
  }, [makeReadingAnchor, readingMode, setReadingMode, unlockProgress])

  const changeSpread = React.useCallback((layout: typeof pageLayout) => {
    if (layout === pageLayout) return
    unlockProgress()
    setReadingAnchor(makeReadingAnchor())
    setPageLayout(layout)
  }, [makeReadingAnchor, pageLayout, setPageLayout, unlockProgress])

  const changeFontSize = React.useCallback((value: number) => {
    unlockProgress()
    setReadingAnchor(makeReadingAnchor())
    setFontSize(normalizeFontSize(value))
  }, [makeReadingAnchor, setFontSize, unlockProgress])

  const scrollToBlock = React.useCallback((pending: PendingScroll) => {
    if (!Number.isInteger(pending.blockIndex)) return
    const container = contentRef.current
    const target = container?.querySelector<HTMLElement>(`[data-block-index="${pending.blockIndex}"]`) ?? null
    const flash = () => {
      if (!pending.flash || !target) return
      target.classList.add('dsh-readpilot-flash')
      window.setTimeout(() => target.classList.remove('dsh-readpilot-flash'), 1500)
    }
    if (isTextFormat && effectiveMode === 'paged') {
      const fraction = blockJumpFraction(pending.blockOffset ?? 0, target?.textContent?.length ?? 0)
      textPager.goToBlock(pending.blockIndex!, fraction)
      flash()
      return
    }
    if (!target) return
    target.scrollIntoView({ block: 'center', behavior: 'smooth' })
    flash()
  }, [effectiveMode, isTextFormat, textPager.goToBlock])

  React.useEffect(() => {
    const pending = pendingScrollRef.current
    if (!pending || screen.kind !== 'book') return
    if (screen.content.chapterId !== pending.chapterId) return
    pendingScrollRef.current = null
    const frame = requestAnimationFrame(() => scrollToBlock(pending))
    return () => cancelAnimationFrame(frame)
  }, [screen, scrollToBlock])

  React.useEffect(() => {
    if (effectiveMode !== 'scroll' || screen.kind !== 'book' || !readingAnchor) return
    if (readingAnchor.chapterId !== screen.content.chapterId) return
    const scroller = contentRef.current
    if (!scroller || scrollAnchorAppliedRef.current === readingAnchor.token) return
    scrollAnchorAppliedRef.current = readingAnchor.token
    const timer = window.setTimeout(() => {
      scroller.scrollTop = scrollOffset(readingAnchor.fraction, scroller.scrollHeight, scroller.clientHeight)
    }, 50)
    return () => window.clearTimeout(timer)
  }, [effectiveMode, readingAnchor, screen])

  const goChapter = React.useCallback((delta: number) => {
    if (screen.kind !== 'book') return
    const item = screen.detail.toc[chapterIndex + delta]
    if (item) { progressSkipRef.current = false; void selectChapter(screen.detail.book.id, item.id) }
  }, [chapterIndex, screen, selectChapter])

  const jumpToPage = React.useCallback((page: number) => {
    if (screen.kind !== 'book' || screen.detail.book.format !== 'pdf') return
    const items = screen.detail.toc.filter(item => typeof item.page === 'number' && item.page! > 0)
    if (items.length === 0) return
    const target = items
      .filter(item => item.page! <= page)
      .sort((left, right) => right.page! - left.page!)[0] ?? items[0]
    progressSkipRef.current = false
    void selectChapter(screen.detail.book.id, target.id, { flash: true })
    if (typeof window !== 'undefined' && window.innerWidth <= 1100) setChatOpen(false)
  }, [screen, selectChapter, setChatOpen])

  const openOtherBook = React.useCallback((target: ReaderJumpTarget) => {
    const sidebar = runtime.sidebarRight
    if (!sidebar || typeof sidebar.openResource !== 'function') {
      setChatError(t('chatJumpOtherBook'))
      return
    }
    try {
      const address = buildReaderResource(target.bookId, target.chapterId, target.offset)
      sidebar.openResource(address, { params: { address } })
    } catch {
      setChatError(t('chatJumpOtherBook'))
    }
  }, [runtime, setChatError, t])

  const applySource = React.useCallback((next: boolean) => {
    if (screen.kind !== 'book') return
    const screenFormat = screen.detail.book.format
    if (screenFormat !== 'epub' && screenFormat !== 'pdf') return
    progressSkipRef.current = false
    reflowModeRef.current = next
    setBookReflow(next)
    const page = visual?.kind === 'pdf' ? visual.page : null
    setVisual(visualForChapter(screen.detail, screen.content.chapterId, next))
    if (screenFormat === 'pdf') {
      if (next && page) {
        const target = screen.detail.toc
          .filter(item => typeof item.page === 'number' && item.page! <= page)
          .sort((left, right) => right.page! - left.page!)[0] ?? screen.detail.toc[0]
        setReadingAnchor(makeReadingAnchor(target.id, 0))
        if (target) void selectChapter(screen.detail.book.id, target.id)
      } else {
        setReadingAnchor(makeReadingAnchor())
        if (!next && page) setVisual(pdfVisual(page))
      }
    } else {
      setReadingAnchor(makeReadingAnchor())
    }
  }, [makeReadingAnchor, reflowModeRef, screen, selectChapter, setBookReflow, setVisual, visual])

  const backToLibrary = React.useCallback(() => {
    openTokenRef.current += 1; chapterTokenRef.current += 1; bumpNavigation()
    clearProgressWarning('')
    setScreen({ kind: 'library' })
    setSelection(null)
    setVisual(null)
    visualApi.setPageView(null); visualApi.setVisualError('')
    pendingScrollRef.current = null
    void refresh()
  }, [bumpNavigation, clearProgressWarning, refresh, setScreen, setSelection, setVisual, visualApi])

  return {
    readingAnchor,
    setReadingAnchor,
    anchorTokenRef, navigationTokenRef,
    progressSkipRef, dismissProgressWarning: () => prefs.setProgressWarning(''), acceptHostProgress,
    contentRef,
    selectChapter,
    openBook,
    openOtherBook,
    backToLibrary,
    goChapter,
    jumpToPage,
    applySource,
    makeReadingAnchor,
    changeFlow,
    changeSpread,
    changeFontSize,
    activeChapterId,
    chapterIndex,
    chapterTotal,
    toc,
    textPageWidth,
    textPager,
    ...visualApi,
    ...progress,
    format, supportedFormat,
  }
}

export type ReaderView = ReturnType<typeof useReaderView>
