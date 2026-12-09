import type { ActionState, ActionResultError } from './action-result.ts'
import type { ReadStatus } from './library.ts'
import type { NoteFileRecord } from './notes.ts'
import type { NoteRecord } from './notes.ts'

export const ACTIONS_ENDPOINTS = {
  readerActions: 'readerActions',
  readerReceipts: 'readerReceipts',
} as const

export type ReaderActionType = 'goto' | 'open_panel' | 'select' | 'notesRefresh' | 'libraryRefresh'

export type ReaderActionError = ActionResultError

export interface ReaderAction {
  id: string
  type: ReaderActionType
  state: ActionState
  attempts: number
  createdAt: number
  updatedAt: number
  leaseUntil?: number
  error?: ReaderActionError
  dedupeKey?: string
  bookId?: string
  bookTitle?: string
  chapterId?: string
  offset?: number
  quote?: string
  blockIndex?: number
  blockOffset?: number
}

export interface ReaderActionInput {
  type: ReaderActionType
  bookId?: string
  bookTitle?: string
  chapterId?: string
  offset?: number
  quote?: string
  blockIndex?: number
  blockOffset?: number
  /** Collapse a duplicate while an identical action is still pending. */
  dedupeKey?: string
}

export interface ReaderActionAck {
  actionId: string
  state: 'succeeded' | 'failed' | 'cancelled'
  /** Required for an executing action; a stale attempt cannot overwrite a newer lease. */
  attempt?: number
  error?: string
  retryable?: boolean
}

export interface ReaderActionFilter {
  types?: ReaderActionType[]
  bookId?: string
}

export type ReaderReceiptType =
  | 'annotation.add'
  | 'bookmark.add'
  | 'annotation.update'
  | 'annotation.delete'
  | 'longNote.write'
  | 'longNote.delete'
  | 'tag.update'
  | 'status.update'

export type ReaderUndo =
  | { kind: 'deleteNote'; bookId: string; noteId: string }
  | { kind: 'restoreNote'; bookId: string; note: NoteRecord }
  | { kind: 'restoreNoteFile'; bookId: string; note: NoteFileRecord; body: string }
  | { kind: 'deleteNoteFile'; bookId: string; noteId: string }
  | { kind: 'setTags'; bookId: string; tags: string[] }
  | { kind: 'setStatus'; bookId: string; status: ReadStatus | null }

export interface ReaderActionReceipt {
  id: string
  type: ReaderReceiptType
  bookId?: string
  bookTitle?: string
  /** Agent 会话 id；用户自己的写操作与旧 Host 记录的回执没有这个字段。 */
  sessionId?: string
  summary: string
  createdAt: number
  undoable: boolean
  undoneAt?: number
  undo?: ReaderUndo
}

export interface ReaderReceiptInput {
  type: ReaderReceiptType
  bookId?: string
  bookTitle?: string
  sessionId?: string
  summary: string
  undo?: ReaderUndo
}

export interface ReaderReceiptFilter {
  bookId?: string
  limit?: number
}
