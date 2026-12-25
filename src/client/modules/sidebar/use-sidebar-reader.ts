import { React } from '../../runtime.ts'
import { noteLayoutKey } from '../../lib/helpers.ts'
import { buildReaderResource } from '../reader/resource.ts'
import { useNotes } from '../notes/use-notes.ts'
import { useTextPager } from '../reader/use-text-pager.ts'
import { useVisual } from '../reader/use-visual.ts'
import { useSelectionDismiss } from '../reader/use-selection-dismiss.ts'
import { useChatJump } from '../reader/use-chat-jump.ts'
import { useReaderActions } from '../reader/use-reader-actions.ts'
import { useActionReceipts } from '../reader/use-action-receipts.ts'
import { useSidebarProgress } from './use-sidebar-progress.ts'
import { useSidebarResource } from './use-sidebar-resource.ts'
import { visualForChapter } from '../reader/screen.ts'
import { epubPagedFraction } from '../reader/paging.ts'
import { prefillCompanionQuote, preserveSidebarVisual, consumePendingBlock, markSidebarProgressIntent, sidebarNavigation, sidebarProgressKey } from './navigation.ts'
import type { ReaderAction, ReaderActionType } from '../../../shared/contracts/actions.ts'
import type { CallRpc, ComposerInputActions, SelectChapter, TextFn, Visual } from '../../lib/types.ts'
import type { SidebarMode, SidebarProgressTarget } from './navigation.ts'

const SIDEBAR_ACTION_TYPES: ReaderActionType[] = ['goto', 'open_panel', 'notesRefresh']; const SIDEBAR_FONT_SIZE = 15

export interface SidebarReaderProps {
  call: CallRpc
  t: TextFn
  sessionId?: string
  inputActions?: ComposerInputActions | null
  useTabInfo?: () => {
    tab?: {
      contentId?: string
      navigation?: { revision?: number; params?: { address?: string } }
    }
  } | null
  openResource?: (address: string) => void
}

export function useSidebarReader({ call, t, sessionId, inputActions, useTabInfo, openResource }: SidebarReaderProps) {
  const sidebarVisualRef = React.useRef<{ mode: SidebarMode; setVisual: (value: Visual | null | ((previous: Visual | null) => Visual | null)) => void } | null>(null)
  const resource = useSidebarResource({ call, t, sessionId, useTabInfo, visualRef: sidebarVisualRef })
  const {
    book,
    screen,
    mode,
    setMode,
    loading, error, progressWarning,
    setError,
    anchor, setAnchor,
    selection, setSelection,
    anchorTokenRef,
    progressIntentRef,
    pendingBlockRef,
    palette,
    contentRef,
    rootRef,
    visualBookRef,
    selectChapter,
  } = resource

  const noopSetChatOpen = React.useCallback(() => {}, [])

  // 进度只在用户真的翻页或跳转后回写；目录与弹层上的滚轮不算翻页。
  const markUserNavigation = React.useCallback((target: SidebarProgressTarget) => {
    markSidebarProgressIntent(progressIntentRef.current, target)
  }, [progressIntentRef])

  const jumpToChapter = React.useCallback<SelectChapter>((bookId, chapterId, target) => {
    markUserNavigation({ bookId, chapterId })
    return selectChapter(bookId, chapterId, target)
  }, [markUserNavigation, selectChapter])

  const openOtherBook = React.useCallback((target: any) => {
    const address = buildReaderResource(target.bookId, target.chapterId, target.offset)
    if (openResource) openResource(address)
    else setError(t('chatJumpOtherBook'))
  }, [openResource, t])

  useChatJump({
    call, screen, t,
    selectChapter: jumpToChapter,
    setChatError: setError,
    setChatOpen: noopSetChatOpen,
    openOtherBook,
  })

  const textPager = useTextPager({
    enabled: mode === 'text' && screen.kind === 'book',
    layout: 'single',
    screen,
    fontSize: SIDEBAR_FONT_SIZE,
    anchor,
    selectChapter,
  })
  React.useEffect(() => {
    if (mode !== 'text') {
      pendingBlockRef.current = null
      return
    }
    if (screen.kind !== 'book') return
    const pending = pendingBlockRef.current
    if (!pending || pending.chapterId !== screen.content.chapterId) return
    // 块尚未渲染时保留 pending，等下一次渲染重试，避免落到块首。
    if (consumePendingBlock(pending, contentRef.current, textPager.goToBlock)) {
      pendingBlockRef.current = null
      markUserNavigation({ bookId: screen.detail.book.id, chapterId: screen.content.chapterId })
    }
  }, [contentRef, markUserNavigation, mode, pendingBlockRef, screen, textPager])

  const {
    visual,
    setVisual,
    pageViews,
    pageView,
    loadedView,
    pdfPageCount,
    visualLoading,
    visualError,
    epubPage,
    epubPageCount,
    epubMeasured,
    epubFrameRef,
    epubReady,
    epubError,
    epubRetryKey,
    retryEpub,
    onPdfMouseUp,
    stepPdfPage,
    goPdfPage: jumpPdfPage,
    goEpubPage,
    onEpubLoad,
  } = useVisual({
    call,
    t,
    screen,
    palette,
    setSelection,
    selectChapter,
    readingMode: 'paged',
    layout: 'single',
    anchor,
  })
  sidebarVisualRef.current = { mode, setVisual }

  const visualProgressRef = React.useRef('')
  React.useEffect(() => {
    if (screen.kind !== 'book' || mode !== 'original') {
      visualBookRef.current = ''
      visualProgressRef.current = ''
      setVisual(null)
      return
    }
    const bookId = screen.detail.book.id
    const bookChanged = visualBookRef.current !== bookId
    visualBookRef.current = bookId
    const progressKey = sidebarProgressKey(screen.detail.progress)
    const progressChanged = !bookChanged && visualProgressRef.current !== progressKey
    visualProgressRef.current = progressKey
    // 打开时按已存进度还原 PDF 页码；扫描版目录只有一项，只能靠百分比反推。
    const target = visualForChapter(screen.detail, screen.content.chapterId, false, screen.detail.progress)
    const intent = progressIntentRef.current
    const followProgress = progressChanged
      && !(intent.pending && intent.target?.bookId === bookId && intent.target.page !== undefined)
    setVisual(previous => preserveSidebarVisual(previous, target, bookChanged, followProgress))
  }, [mode, progressIntentRef, screen, setVisual])

  const activeChapterId = screen.kind === 'book'
    ? (visual?.kind === 'pdf'
      ? screen.detail.toc.find((item: any) => item.page === visual.page)?.id ?? screen.content.chapterId
      : screen.content.chapterId)
    : null
  const activeBookId = screen.kind === 'book' ? screen.detail.book.id : null

  const progress = useSidebarProgress({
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
  })
  const { chapterIndex, chapterTotal, readingPercent } = progress

  const [historyOpen, setHistoryOpen] = React.useState(false)
  const {
    noteLayerRef,
    noteLayersRef,
    noteEditor,
    noteDraft,
    setNoteDraft,
    noteColor,
    setNoteColor,
    noteSaving,
    noteError,
    noteInputRef,
    closeNoteEditor,
    openNoteEditor,
    addHighlight,
    deleteNote,
    saveNote,
    loadNotes,
  } = useNotes({
    call,
    t,
    screen,
    activeBookId,
    activeChapterId: activeChapterId ?? '',
    visual,
    pageView,
    pageViews,
    palette,
    fontSize: SIDEBAR_FONT_SIZE,
    paged: true,
    layout: 'single',
    contentRef,
    epubFrameRef,
    epubReady,
    selection,
    setSelection,
    selectChapter,
    layoutKey: noteLayoutKey(textPager.page, textPager.layoutReady, ''),
  })
  useSelectionDismiss(selection, setSelection, epubFrameRef)

  const onReaderAction = React.useCallback(async (action: ReaderAction) => {
    if (action.type === 'notesRefresh') {
      if (action.bookId === activeBookId) await loadNotes()
      return
    }
    if (action.type === 'libraryRefresh') return
    if (!action.bookId || !action.chapterId) return
    if (action.bookId === activeBookId) {
      markUserNavigation({ bookId: action.bookId, chapterId: action.chapterId })
      await selectChapter(action.bookId, action.chapterId, {
        ...(typeof action.offset === 'number' ? { offset: action.offset } : {}),
        flash: true,
      })
    } else if (openResource) {
      openResource(buildReaderResource(action.bookId, action.chapterId, action.offset))
    }
  }, [activeBookId, loadNotes, markUserNavigation, openResource, selectChapter])

  useReaderActions({
    call,
    bookId: activeBookId,
    types: SIDEBAR_ACTION_TYPES, role: 'sidebar',
    onAction: onReaderAction,
  })

  const {
    receipts: actionReceipts,
    busyId: undoBusyId,
    undo: undoAgentAction,
    refresh: refreshActionReceipts,
  } = useActionReceipts({
    call,
    bookId: activeBookId,
    onUndone: async () => {
      await loadNotes()
    },
  })

  const canAskCompanion = typeof inputActions?.insertQuote === 'function' || typeof inputActions?.setDraft === 'function'
  const askCompanion = React.useCallback(() => {
    if (!selection || screen.kind !== 'book') return
    window.getSelection()?.removeAllRanges()
    epubFrameRef.current?.contentWindow?.getSelection()?.removeAllRanges()
    prefillCompanionQuote(inputActions, selection.text)
    setSelection(null)
  }, [epubFrameRef, inputActions, screen.kind, selection, setSelection])

  const canOriginal = screen.kind === 'book' && (screen.detail.book.format === 'epub' || screen.detail.book.format === 'pdf')
  const switchMode = (next: SidebarMode) => {
    if (next === mode || (next === 'original' && !canOriginal)) return
    if (screen.kind === 'book' && screen.detail.scanOnly && next === 'text') return
    const fraction = screen.kind === 'book'
      ? mode === 'text'
        ? textPager.chapterFraction
        : visual?.kind === 'epub'
          ? epubPagedFraction(epubPage, epubPageCount, epubMeasured)
          : 0
      : 0
    if (screen.kind === 'book') {
      setAnchor({ chapterId: screen.content.chapterId, fraction, token: ++anchorTokenRef.current })
    }
    setMode(next)
  }

  const pdfTotal = pdfPageCount || pageView?.pageCount || (screen.kind === 'book' ? screen.detail.pageCount ?? 0 : 0)
  const nav = sidebarNavigation({
    intent: progressIntentRef.current, screen, mode, visual, textPager, pageCount: pdfTotal,
    epub: { page: epubPage, pageCount: epubPageCount, measured: epubMeasured, goPage: goEpubPage }, pdf: { step: stepPdfPage, jump: jumpPdfPage },
  })

  const barProps = screen.kind === 'book'
    ? mode === 'text'
      ? {
        pageStart: textPager.pageStart,
        pageEnd: textPager.pageEnd,
        pageTotal: textPager.pageTotal,
        percent: readingPercent,
        chapterIndex,
        chapterTotal,
        canPrev: textPager.canPrev,
        canNext: textPager.canNext,
        onPrev: () => nav.text(-1),
        onNext: () => nav.text(1),
      }
      : visual?.kind === 'pdf'
        ? {
          pageStart: visual.page,
          pageEnd: visual.page,
          pageTotal: pdfTotal,
          percent: readingPercent,
          chapterIndex,
          chapterTotal,
          canPrev: visual.page > 1,
          canNext: pdfTotal > 0 && visual.page < pdfTotal,
          onPrev: () => nav.pdf(-1),
          onNext: () => nav.pdf(1),
        }
        : {
          pageStart: epubPage + 1,
          pageEnd: epubPage + 1,
          pageTotal: epubPageCount,
          percent: readingPercent,
          chapterIndex,
          chapterTotal,
          canPrev: epubPage > 0 || chapterIndex > 0,
          canNext: epubPage + 1 < epubPageCount || chapterIndex < chapterTotal - 1,
          onPrev: () => nav.epub(-1),
          onNext: () => nav.epub(1),
        }
    : null

  return {
    t,
    book,
    screen,
    mode,
    loading,
    error,
    progressWarning,
    contentRef,
    rootRef,
    markUserNavigation,
    progressIntentRef,
    onSidebarWheel: progress.onSidebarWheel,
    textPager,
    visual,
    pageViews,
    loadedView,
    pdfPageCount,
    visualLoading, visualError,
    epubError, epubRetryKey, retryEpub,
    stepPdfPage,
    goPdfPage: nav.pdfPage,
    onPdfMouseUp,
    onEpubLoad,
    epubFrameRef,
    selection,
    noteLayerRef,
    noteLayersRef,
    noteEditor,
    noteDraft,
    setNoteDraft,
    noteColor,
    setNoteColor,
    noteSaving,
    noteError,
    noteInputRef,
    activeBookId,
    activeChapterId,
    selectChapter,
    deleteNote,
    closeNoteEditor,
    saveNote,
    openNoteEditor,
    addHighlight,
    canAskCompanion,
    askCompanion,
    chapterIndex: progress.chapterIndex,
    chapterTotal: progress.chapterTotal,
    canOriginal,
    switchMode,
    barProps,
    historyOpen,
    setHistoryOpen,
    actionReceipts,
    undoBusyId,
    undoAgentAction,
    refreshActionReceipts,
  }
}
