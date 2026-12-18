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
import { prefillCompanionQuote, preserveSidebarVisual, consumePendingBlock, markSidebarProgressIntent, sidebarProgressKey } from './navigation.ts'
import type { ReaderAction, ReaderActionType } from '../../../shared/contracts/actions.ts'
import type { CallRpc, ComposerInputActions, SelectChapter, TextFn } from '../../lib/types.ts'
import type { SidebarMode } from './navigation.ts'

const SIDEBAR_ACTION_TYPES: ReaderActionType[] = ['goto', 'open_panel', 'notesRefresh']
const SIDEBAR_FONT_SIZE = 15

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
  const resource = useSidebarResource({ call, t, sessionId, useTabInfo })
  const {
    book,
    screen,
    mode,
    setMode,
    loading,
    error,
    setError,
    anchor,
    setAnchor,
    selection,
    setSelection,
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
  const markUserNavigation = React.useCallback((event?: { target?: unknown }) => {
    const target = event?.target
    if (target instanceof Element && target.closest('.dsh-readpilot-sidebar-toc-layer, [role="dialog"]')) return
    markSidebarProgressIntent(progressIntentRef.current)
  }, [progressIntentRef])

  const jumpToChapter = React.useCallback<SelectChapter>((bookId, chapterId, target) => {
    markUserNavigation()
    return selectChapter(bookId, chapterId, target)
  }, [markUserNavigation, selectChapter])

  const openOtherBook = React.useCallback((target: any) => {
    const address = buildReaderResource(target.bookId, target.chapterId, target.offset)
    if (openResource) openResource(address)
    else setError(t('chatJumpOtherBook'))
  }, [openResource, t])

  useChatJump({
    call,
    screen,
    t,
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
      markUserNavigation()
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
    onPdfMouseUp,
    stepPdfPage,
    goPdfPage,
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
    setVisual(previous => preserveSidebarVisual(previous, target, bookChanged, progressChanged))
  }, [mode, screen, setVisual])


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
      markUserNavigation()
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
    types: SIDEBAR_ACTION_TYPES,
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
        onPrev: () => { markUserNavigation(); textPager.goPage(-1) },
        onNext: () => { markUserNavigation(); textPager.goPage(1) },
      }
      : visual?.kind === 'pdf'
        ? {
          pageStart: visual.page,
          pageEnd: visual.page,
          pageTotal: pdfPageCount,
          percent: readingPercent,
          chapterIndex,
          chapterTotal,
          canPrev: visual.page > 1,
          canNext: visual.page < (pdfPageCount || visual.page),
          onPrev: () => { markUserNavigation(); stepPdfPage(-1) },
          onNext: () => { markUserNavigation(); stepPdfPage(1) },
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
          onPrev: () => { markUserNavigation(); goEpubPage(-1) },
          onNext: () => { markUserNavigation(); goEpubPage(1) },
        }
    : null

  // 原版 EPUB 的翻页滚轮发生在 iframe 文档里，父文档收不到，只能单独监听。
  React.useEffect(() => {
    const doc = epubFrameRef.current?.contentDocument
    if (!doc) return
    const onWheel = () => { markSidebarProgressIntent(progressIntentRef.current) }
    doc.addEventListener('wheel', onWheel, { capture: true, passive: true })
    return () => doc.removeEventListener('wheel', onWheel, { capture: true })
  }, [epubFrameRef, epubReady, progressIntentRef])

  return {
    t,
    book,
    screen,
    mode,
    loading,
    error,
    contentRef,
    rootRef,
    markUserNavigation,
    textPager,
    visual,
    pageViews,
    loadedView,
    pdfPageCount,
    visualLoading,
    visualError,
    stepPdfPage,
    goPdfPage,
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
