import { React } from '../../runtime.ts'
import { pdfChapterIdForPage } from '../../lib/helpers.ts'
import { HIDDEN_POLL_INTERVAL_MS, useBackgroundGate } from '../companion/background-gate.ts'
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

/** `reader_goto` 等工具承诺 1 秒内响应，面板可见时动作轮询保持 1 秒。 */
const ACTIONS_POLL_MS = 1000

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
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve()
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(finish)
    // 后台标签页会暂停 rAF，用定时器保证等待不会永久挂起。
    setTimeout(finish, 50)
  })
}

function waitFor<T>(read: () => T | null, message: string, timeoutMs = 2500): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false
    let frame: any = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (value?: T, error?: SelectionActionError) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      if (frame) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
        else clearTimeout(frame)
      }
      if (error) reject(error)
      else resolve(value as T)
    }
    const tick = () => {
      if (settled) return
      let value: T | null = null
      try {
        value = read()
      } catch {
        // DOM 可能在渲染/重排中暂时不可读，按未就绪继续等待。
        value = null
      }
      if (value) {
        finish(value)
        return
      }
      if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(tick)
      else frame = setTimeout(tick, 16)
    }
    // 超时用独立定时器，不依赖 rAF 是否继续触发。
    timer = setTimeout(() => finish(undefined, new SelectionActionError(message, true)), timeoutMs)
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

  // 动作与回执与首屏无关：首屏渲染完成且面板可见后才开始轮询，恢复可见时立刻补一次。
  const gate = useBackgroundGate(activeBookId)

  useReaderActions({
    call,
    bookId: activeBookId,
    onAction: onReaderAction,
    intervalMs: gate ? ACTIONS_POLL_MS : HIDDEN_POLL_INTERVAL_MS,
  })

  const receipts = useActionReceipts({
    call,
    bookId: activeBookId,
    active: gate,
    t,
    onUndone: async () => {
      await refresh()
      if (activeBookId) await loadNotes()
    },
  })

  return receipts
}
