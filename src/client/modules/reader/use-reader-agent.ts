import { React } from '../../runtime.ts'
import { pdfChapterIdForPage } from '../../lib/helpers.ts'
import { useReaderActions } from './use-reader-actions.ts'
import { useActionReceipts } from './use-action-receipts.ts'
import {
  applyNativeSelection,
  documentQuoteRange,
  pdfQuoteRange,
  requireSelectionBook,
  selectionFromRange,
  SelectionActionError,
  textQuoteRange,
} from './selection-action.ts'
import type { ReaderView } from './use-reader-view.ts'
import type { CallRpc, Screen, Selection, TextFn } from '../../lib/types.ts'
import type { ReaderAction } from '../../../shared/contracts/actions.ts'

interface ReaderAgentOptions {
  call: CallRpc
  screen: Screen
  view: ReaderView
  paged: boolean
  t: TextFn
  setSelection: (value: Selection | null) => void
  loadNotes: () => Promise<void>
  refresh: () => Promise<void>
  openOtherBook: (target: { bookId: string; chapterId: string; offset?: number }) => void
}

function nextFrame(): Promise<void> {
  return new Promise(resolve => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve())
    else setTimeout(resolve, 16)
  })
}

function waitFor<T>(read: () => T | null, message: string, timeoutMs = 2500): Promise<T> {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const tick = () => {
      let value: T | null = null
      try {
        value = read()
      } catch {
        // DOM 可能在渲染/重排中暂时不可读，按未就绪继续等待。
        value = null
      }
      if (value) {
        resolve(value)
        return
      }
      if (Date.now() - started >= timeoutMs) {
        reject(new SelectionActionError(message, true))
        return
      }
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick)
      else setTimeout(tick, 16)
    }
    tick()
  })
}

/** Host-pushed reader actions and the undoable receipt history. */
export function useReaderAgent({
  call,
  screen,
  view,
  paged,
  t,
  setSelection,
  loadNotes,
  refresh,
  openOtherBook,
}: ReaderAgentOptions) {
  const activeBookId = screen.kind === 'book' ? screen.detail.book.id : null
  const screenRef = React.useRef(screen)
  screenRef.current = screen
  const viewRef = React.useRef(view)
  viewRef.current = view

  const selectPassage = React.useCallback(async (action: ReaderAction) => {
    setSelection(null)
    try {
      const current = screenRef.current
      const currentBookId = current.kind === 'book' ? current.detail.book.id : null
      const bookId = requireSelectionBook(action.bookId, currentBookId, t('selectionBookNotOpen'))
      if (current.kind !== 'book' || !action.chapterId) {
        throw new SelectionActionError(t('selectionInvalid'), false)
      }
      if (current.detail.scanOnly) {
        throw new SelectionActionError(t('selectionScanOnly'), false)
      }
      const quote = typeof action.quote === 'string' ? action.quote.trim() : ''
      if (!quote) throw new SelectionActionError(t('selectionInvalid'), false)
      const opened = await viewRef.current.selectChapter(bookId, action.chapterId, {
        ...(typeof action.offset === 'number' ? { offset: action.offset } : {}),
        ...(typeof action.blockOffset === 'number' ? { blockOffset: action.blockOffset } : {}),
        flash: false,
      })
      if (!opened) throw new SelectionActionError(t('selectionLoadFailed'), true)
      await waitFor(() => {
        const value = screenRef.current
        return value.kind === 'book' && value.content.chapterId === action.chapterId ? value : null
      }, t('selectionTimeout'))

      const modeView = viewRef.current
      if (modeView.visual?.kind === 'pdf') {
        await waitFor(() => {
          const current = viewRef.current
          const book = screenRef.current
          if (book.kind !== 'book' || current.visual?.kind !== 'pdf' || !current.loadedView) return null
          return current.loadedView.bookId === book.detail.book.id
            && current.loadedView.page === current.visual.page
            ? current
            : null
        }, t('selectionTimeout'))
        const visual = await waitFor(
          () => document.querySelector('.dsh-readpilot-panel .dsh-readpilot-visual'),
          t('selectionTimeout'),
        )
        await waitFor(
          () => visual.querySelector('.dsh-readpilot-pdf-text-item'),
          t('selectionTimeout'),
        )
        const found = pdfQuoteRange(visual, quote, action.offset ?? 0)
        if (!found) throw new SelectionActionError(t('selectionQuoteNotFound'), false)
        applyNativeSelection(found.range)
        const pageChapter = found.page === undefined
          ? action.chapterId
          : pdfChapterIdForPage(screenRef.current, found.page, action.chapterId)
        setSelection(selectionFromRange(found.range, {
          text: found.text,
          blockIndex: found.blockIndex,
          blockOffset: found.blockOffset,
          chapterId: pageChapter,
          viewportWidth: window.innerWidth,
        }))
        return
      }

      if (modeView.visual?.kind === 'epub') {
        const frame = await waitFor(() => {
          const current = viewRef.current
          if (current.visual?.kind !== 'epub') return null
          const element = current.epubFrameRef.current
          const doc = element?.contentDocument
          return element && doc?.body && doc.URL === element.src ? element : null
        }, t('selectionTimeout'))
        const doc = frame.contentDocument
        if (!doc) throw new SelectionActionError(t('selectionTimeout'), true)
        let found = documentQuoteRange(doc, quote, action.offset ?? 0)
        if (!found) {
          found = await waitFor(
            () => documentQuoteRange(doc, quote, action.offset ?? 0),
            t('selectionQuoteNotFound'),
            900,
          ).catch(() => null)
        }
        if (!found) throw new SelectionActionError(t('selectionQuoteNotFound'), false)
        found.range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
        await nextFrame()
        const currentFrame = viewRef.current.epubFrameRef.current
        applyNativeSelection(found.range, currentFrame)
        setSelection(selectionFromRange(found.range, {
          text: found.text,
          blockIndex: action.blockIndex ?? 0,
          blockOffset: action.blockOffset ?? 0,
          chapterId: action.chapterId,
          frame: currentFrame,
          viewportWidth: window.innerWidth,
        }))
        return
      }

      const root = await waitFor(
        () => viewRef.current.contentRef.current?.querySelector('.dsh-readpilot-reader-inner') ?? null,
        t('selectionTimeout'),
      )
      if (paged) {
        await waitFor(
          () => viewRef.current.textPager.layoutReady ? viewRef.current : null,
          t('selectionTimeout'),
        )
        await nextFrame()
      }
      let found = textQuoteRange(root, quote, action.blockIndex ?? null, action.blockOffset ?? 0, action.offset ?? 0)
      if (!found) {
        found = await waitFor(
          () => textQuoteRange(root, quote, action.blockIndex ?? null, action.blockOffset ?? 0, action.offset ?? 0),
          t('selectionQuoteNotFound'),
          900,
        ).catch(() => null)
      }
      if (!found) throw new SelectionActionError(t('selectionQuoteNotFound'), false)
      if (!paged) {
        found.range.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'auto' })
        await nextFrame()
      }
      applyNativeSelection(found.range)
      const fallback = found.blockIndex === null
        ? null
        : root.querySelector(`[data-block-index="${found.blockIndex}"]`)?.getBoundingClientRect() ?? null
      setSelection(selectionFromRange(found.range, {
        text: found.text,
        blockIndex: found.blockIndex,
        blockOffset: found.blockOffset,
        chapterId: action.chapterId,
        fallbackRect: fallback,
        viewportWidth: window.innerWidth,
      }))
    } catch (error) {
      setSelection(null)
      throw error
    }
  }, [paged, setSelection, t])

  const onReaderAction = React.useCallback(async (action: ReaderAction) => {
    if (action.type === 'select') {
      await selectPassage(action)
      return
    }
    if (action.type === 'libraryRefresh') {
      await refresh()
      return
    }
    if (action.type === 'notesRefresh') {
      if (action.bookId === activeBookId) await loadNotes()
      return
    }
    if (!action.bookId || !action.chapterId) return
    if (action.bookId === activeBookId) {
      await view.selectChapter(action.bookId, action.chapterId, {
        ...(typeof action.offset === 'number' ? { offset: action.offset } : {}),
        flash: true,
      })
    } else {
      openOtherBook({ bookId: action.bookId, chapterId: action.chapterId, offset: action.offset })
    }
  }, [activeBookId, loadNotes, openOtherBook, refresh, selectPassage, view.selectChapter])

  useReaderActions({ call, bookId: activeBookId, onAction: onReaderAction })

  const receipts = useActionReceipts({
    call,
    bookId: activeBookId,
    onUndone: async () => {
      await refresh()
      if (activeBookId) await loadNotes()
    },
  })

  return receipts
}
