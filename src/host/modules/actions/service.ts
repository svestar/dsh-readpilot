import type {
  ReaderAction,
  ReaderActionAck,
  ReaderActionInput,
  ReaderActionReceipt,
  ReaderActionType,
  ReaderReceiptInput,
} from '../../../shared/contracts/actions.ts'
import type { ReadStatus } from '../../../shared/contracts/library.ts'
import type { NoteRecord } from '../../../shared/contracts/notes.ts'
import type { Book } from '../library/book.ts'
import type { NoteFileStore } from '../notes/files/index.ts'
import { ReaderError } from '../../lib/errors.ts'
import { createReaderActionStore } from './store.ts'

export interface ActionsServiceDependencies {
  resolveBook(bookId: unknown): Promise<Book>
  notes: {
    remove(bookId: string, noteId: string): Promise<boolean>
    restore(record: NoteRecord): Promise<NoteRecord>
  }
  noteFiles(): Promise<NoteFileStore>
  setTags(bookId: string, tags: string[]): Promise<string[]>
  setStatus(bookId: string, status: ReadStatus | null): Promise<ReadStatus | null>
  notesEnabled(bookId: string): boolean
  rebuildNotesContext(bookId: string): Promise<number>
  refreshCompanionContexts(bookId: string): Promise<void>
}

export function createActionsService(deps: ActionsServiceDependencies) {
  const store = createReaderActionStore()

  async function pushReaderAction(action: ReaderActionInput): Promise<ReaderAction> {
    return store.push(action)
  }

  async function recordReaderReceipt(input: ReaderReceiptInput): Promise<ReaderActionReceipt> {
    return store.addReceipt(input)
  }

  function recentActionSummary(bookId: string) {
    return store.listReceipts({ bookId, limit: 10 }).map(receipt => ({
      id: receipt.id,
      type: receipt.type,
      summary: receipt.summary,
      createdAt: receipt.createdAt,
      undoable: receipt.undoable,
      status: receipt.undoneAt ? 'undone_by_user' : 'applied',
      ...(receipt.undoneAt ? { undoneAt: receipt.undoneAt } : {}),
    }))
  }

  async function readerReceipts(payload: any = {}): Promise<any> {
    if (payload.action === 'list') {
      const bookId = typeof payload.bookId === 'string' ? payload.bookId : undefined
      return {
        receipts: store.listReceipts({
          bookId,
          limit: Number.isInteger(payload.limit) ? payload.limit : undefined,
        }),
      }
    }
    if (payload.action !== 'undo') {
      throw new ReaderError('invalid-reader-action', `未知动作回执操作：${String(payload.action)}`)
    }
    const receiptId = typeof payload.receiptId === 'string' ? payload.receiptId : ''
    const currentBookId = typeof payload.bookId === 'string' ? payload.bookId : ''
    if (!currentBookId) throw new ReaderError('invalid-reader-action', '撤销动作回执必须提供当前书 bookId')
    const receipt = store.getReceipt(receiptId)
    if (!receipt) throw new ReaderError('receipt-not-found', '动作回执不存在或已过期')
    if (receipt.bookId !== currentBookId) throw new ReaderError('invalid-reader-action', '动作回执不属于当前书')
    if (receipt.undoneAt) throw new ReaderError('already-undone', '这个动作已经撤销')
    if (!receipt.undo) throw new ReaderError('not-undoable', '这个动作不可撤销')
    const undo = receipt.undo
    try {
      if (undo.kind === 'deleteNote') {
        await deps.notes.remove(undo.bookId, undo.noteId)
        if (deps.notesEnabled(undo.bookId)) await deps.rebuildNotesContext(undo.bookId)
        store.push({ type: 'notesRefresh', bookId: undo.bookId, dedupeKey: `notesRefresh:${undo.bookId}` })
      } else if (undo.kind === 'restoreNote') {
        await deps.notes.restore(undo.note)
        if (deps.notesEnabled(undo.bookId)) await deps.rebuildNotesContext(undo.bookId)
        store.push({ type: 'notesRefresh', bookId: undo.bookId, dedupeKey: `notesRefresh:${undo.bookId}` })
      } else if (undo.kind === 'restoreNoteFile') {
        const book = await deps.resolveBook(undo.bookId)
        const files = await deps.noteFiles()
        await files.restore(book, undo.note, undo.body)
        if (deps.notesEnabled(undo.bookId)) await deps.rebuildNotesContext(undo.bookId)
        store.push({ type: 'notesRefresh', bookId: undo.bookId, dedupeKey: `notesRefresh:${undo.bookId}` })
      } else if (undo.kind === 'deleteNoteFile') {
        const book = await deps.resolveBook(undo.bookId)
        const files = await deps.noteFiles()
        await files.remove(book, undo.noteId)
        if (deps.notesEnabled(undo.bookId)) await deps.rebuildNotesContext(undo.bookId)
        store.push({ type: 'notesRefresh', bookId: undo.bookId, dedupeKey: `notesRefresh:${undo.bookId}` })
      } else if (undo.kind === 'setTags') {
        await deps.setTags(undo.bookId, undo.tags)
        store.push({ type: 'libraryRefresh', dedupeKey: 'libraryRefresh' })
      } else if (undo.kind === 'setStatus') {
        await deps.setStatus(undo.bookId, undo.status)
        store.push({ type: 'libraryRefresh', dedupeKey: 'libraryRefresh' })
      }
      const updated = store.markUndone(receiptId)
      await deps.refreshCompanionContexts(undo.bookId)
      return { receipt: updated, undone: true }
    } catch (error) {
      if (error instanceof ReaderError) throw error
      throw new ReaderError('undo-failed', error instanceof Error ? error.message : String(error))
    }
  }

  function actionById(actionId: unknown): ReaderAction {
    const id = typeof actionId === 'string' ? actionId : ''
    if (!id) throw new ReaderError('invalid-reader-action', 'actionId 不能为空')
    const action = store.getAction(id)
    if (!action) throw new ReaderError('action-not-found', '阅读动作不存在或已过期')
    return action
  }

  async function readerAction(payload: any = {}): Promise<{ action: ReaderAction }> {
    const actionId = payload.actionId
    if (payload.action === 'status') return { action: actionById(actionId) }
    if (payload.action === 'retry') {
      const action = actionById(actionId)
      if (action.state !== 'failed') throw new ReaderError('action-not-retryable', '只有失败的阅读动作可以重试')
      if (action.error && !action.error.retryable) throw new ReaderError('action-not-retryable', '这个阅读动作不可重试')
      const retried = store.retryAction(action.id)
      if (!retried) throw new ReaderError('action-not-found', '阅读动作不存在或已过期')
      return { action: retried }
    }
    if (payload.action === 'cancel') {
      const action = actionById(actionId)
      if (action.state !== 'queued' && action.state !== 'executing' && action.state !== 'accepted') {
        throw new ReaderError('action-not-cancellable', '这个阅读动作已经结束')
      }
      const cancelled = store.cancelAction(action.id)
      if (!cancelled) throw new ReaderError('action-not-found', '阅读动作不存在或已过期')
      return { action: cancelled }
    }
    throw new ReaderError('invalid-reader-action', `未知阅读动作操作：${String(payload.action)}`)
  }

  async function readerActions(payload: any = {}): Promise<any> {
    if (payload.action === 'take') {
      const types = Array.isArray(payload.types)
        ? payload.types.filter((value: unknown): value is ReaderActionType =>
          value === 'goto' || value === 'open_panel' || value === 'select'
          || value === 'notesRefresh' || value === 'libraryRefresh')
        : undefined
      const bookId = typeof payload.bookId === 'string' ? payload.bookId : undefined
      return { actions: store.take({ types, bookId }) }
    }
    if (payload.action === 'ack') {
      const state = payload.state
      if (state !== 'succeeded' && state !== 'failed' && state !== 'cancelled') {
        throw new ReaderError('invalid-reader-action', '动作回执状态无效')
      }
      const current = actionById(payload.actionId)
      if (current.attempts === 0) {
        throw new ReaderError('invalid-reader-action', '动作尚未被取走，不能 ack')
      }
      if (current.state !== 'executing') {
        throw new ReaderError('invalid-reader-action', '动作当前不在执行中，不能 ack')
      }
      if (!Number.isInteger(payload.attempt)) {
        throw new ReaderError('invalid-reader-action', '已取走的动作 ack 必须带 attempt')
      }
      const ack: ReaderActionAck = {
        actionId: typeof payload.actionId === 'string' ? payload.actionId : '',
        state,
        ...(Number.isInteger(payload.attempt) ? { attempt: payload.attempt } : {}),
        ...(typeof payload.error === 'string' ? { error: payload.error } : {}),
        ...(typeof payload.retryable === 'boolean' ? { retryable: payload.retryable } : {}),
      }
      const action = store.ack(ack)
      if (!action) throw new ReaderError('action-not-found', '阅读动作不存在或已过期')
      return { action }
    }
    return await readerAction(payload)
  }

  return {
    store,
    pushReaderAction,
    recordReaderReceipt,
    recentActionSummary,
    readerActions,
    readerAction,
    readerReceipts,
  }
}
