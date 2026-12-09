import { h } from '../../runtime.ts'
import type { TextFn } from '../../lib/types.ts'
import type { ReaderActionReceipt } from '../../../shared/contracts/actions.ts'

const LABELS: Record<string, string> = {
  'annotation.add': 'actionAdded',
  'bookmark.add': 'actionBookmarkAdded',
  'annotation.update': 'actionUpdated',
  'annotation.delete': 'actionDeleted',
  'longNote.write': 'actionLongWrite',
  'longNote.delete': 'actionLongDelete',
  'tag.update': 'actionTags',
  'status.update': 'actionStatus',
}

interface ReceiptRowProps {
  t: TextFn
  receipt: ReaderActionReceipt
  busyId: string | null
  onUndo: (receiptId: string) => Promise<void> | void
}

/** One receipt: kind, time, summary and its undo button; shared by the modal and the drawer. */
export function ReceiptRow({ t, receipt, busyId, onUndo }: ReceiptRowProps) {
  return h('article', {
    className: 'dsh-readpilot-action-history-row',
    'data-undone': receipt.undoneAt ? 'true' : 'false',
  },
  h('div', { className: 'dsh-readpilot-action-history-main' },
    h('div', { className: 'dsh-readpilot-action-history-title' },
      h('span', { className: 'dsh-readpilot-action-history-kind' }, t(LABELS[receipt.type] ?? 'actionStatus')),
      h('span', { className: 'dsh-readpilot-action-history-time' }, new Date(receipt.createdAt).toLocaleTimeString())),
    h('div', { className: 'dsh-readpilot-action-history-summary' }, receipt.summary)),
  receipt.undoable && !receipt.undoneAt
    ? h('button', {
      type: 'button',
      className: 'dsh-readpilot-secondary dsh-readpilot-action-history-undo',
      disabled: busyId === receipt.id,
      onClick: () => void onUndo(receipt.id),
    }, t('undo'))
    : h('span', { className: 'dsh-readpilot-action-history-done' }, t('undone')))
}
