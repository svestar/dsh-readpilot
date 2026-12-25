import { React } from '../../runtime.ts'
import { dismissFeedback, notify } from '../common/feedback.ts'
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
  /** 执行前复核：toast 必须仍属于当前书与同一打开代次。 */
  isCurrent?: () => boolean
}

export function notifyAdded(
  t: TextFn,
  message: string,
  noteId: string | undefined,
  undo: UndoContext,
): number {
  return notify({
    tone: 'success',
    message,
    ...(noteId
      ? {
        action: {
          label: t('undo'),
          run: async () => {
            if (undo.isCurrent && !undo.isCurrent()) return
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

export function notifyDeleted(t: TextFn, record: Note, undo: UndoContext): number {
  const restorable = typeof record.chapterId === 'string'
    && typeof record.blockIndex === 'number'
    && typeof record.offset === 'number'
  return notify({
    tone: 'success',
    message: record.kind === 'bookmark' ? t('bookmarkRemoved') : t('noteDeleted'),
    ...(restorable
      ? {
        action: {
          label: t('undo'),
          run: async () => {
            if (undo.isCurrent && !undo.isCurrent()) return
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

export interface NoteFeedbackScope {
  undo: (bookId: string) => UndoContext
  shown: (id: number) => void
}

/** 绑定笔记 toast 的打开代次；切书、回书库或卸载时撤下已显示的旧书 toast。 */
export function useNoteFeedback(
  call: CallRpc,
  activeBookId: string | null,
  reload: () => Promise<void> | void,
): NoteFeedbackScope {
  const generationRef = React.useRef(0)
  const idsRef = React.useRef<number[]>([])
  const bookRef = React.useRef(activeBookId)
  bookRef.current = activeBookId
  React.useEffect(() => () => {
    generationRef.current += 1
    for (const id of idsRef.current) dismissFeedback(id)
    idsRef.current = []
  }, [activeBookId])
  const undo = React.useCallback((bookId: string): UndoContext => {
    const generation = generationRef.current
    return {
      call, bookId, reload,
      isCurrent: () => generationRef.current === generation && bookRef.current === bookId,
    }
  }, [call, reload])
  const shown = React.useCallback((id: number) => { idsRef.current.push(id) }, [])
  return React.useMemo(() => ({ undo, shown }), [undo, shown])
}

export function notifySaved(t: TextFn): void {
  notify({ tone: 'success', message: t('noteSaved') })
}

export function notifyFailed(t: TextFn, prefix: string, reason: string): void {
  notify({ tone: 'error', message: `${prefix}${t('errorSeparator')}${reason}` })
}
