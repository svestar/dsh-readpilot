import { notify } from '../common/feedback.ts'
import { messageOf } from '../../lib/helpers.ts'
import type { CallRpc, Note, TextFn } from '../../lib/types.ts'

/**
 * Feedback wiring for note mutations.
 *
 * Undo reuses the existing note RPCs: an added note is undone by deleting it,
 * a deleted note is undone by re-adding it from the record we still hold. When
 * the add response carries no note id there is nothing to delete, so the item
 * is reported without an undo action rather than offering a broken one.
 */

export interface UndoContext {
  call: CallRpc
  bookId: string
  reload: () => Promise<void> | void
}

export function notifyAdded(
  t: TextFn,
  message: string,
  noteId: string | undefined,
  undo: UndoContext,
): void {
  notify({
    tone: 'success',
    message,
    ...(noteId
      ? {
        action: {
          label: t('undo'),
          run: async () => {
            try {
              await undo.call('notes.delete', { bookId: undo.bookId, noteId })
              await undo.reload()
            } catch (cause) {
              notifyFailed(t, t('error.undo-failed'), messageOf(cause, t))
            }
          },
        },
      }
      : {}),
  })
}

export function notifyDeleted(t: TextFn, record: Note, undo: UndoContext): void {
  const restorable = typeof record.chapterId === 'string'
    && typeof record.blockIndex === 'number'
    && typeof record.offset === 'number'
  notify({
    tone: 'success',
    message: record.kind === 'bookmark' ? t('bookmarkRemoved') : t('noteDeleted'),
    ...(restorable
      ? {
        action: {
          label: t('undo'),
          run: async () => {
            try {
              await undo.call('notes.add', {
                bookId: undo.bookId,
                kind: record.kind,
                color: record.color ?? 'yellow',
                chapterId: record.chapterId,
                blockIndex: record.blockIndex,
                offset: record.offset,
                quote: record.quote ?? '',
                note: record.note ?? '',
                annotation: record.annotation ?? '',
                quotePrefix: record.quotePrefix,
                quoteSuffix: record.quoteSuffix,
                textHash: record.textHash,
                start: record.start,
                end: record.end,
                blockHash: record.blockHash,
                chapterUnresolved: record.chapterUnresolved,
              })
              await undo.reload()
            } catch (cause) {
              notifyFailed(t, t('error.undo-failed'), messageOf(cause, t))
            }
          },
        },
      }
      : {}),
  })
}

export function notifySaved(t: TextFn): void {
  notify({ tone: 'success', message: t('noteSaved') })
}

export function notifyFailed(t: TextFn, prefix: string, reason: string): void {
  notify({ tone: 'error', message: `${prefix}${t('errorSeparator')}${reason}` })
}
