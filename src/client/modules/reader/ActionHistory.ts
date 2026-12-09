import { Modal, h } from '../../runtime.ts'
import { ReceiptRow } from './receipt-row.ts'
import type { TextFn } from '../../lib/types.ts'
import type { ReaderActionReceipt } from '../../../shared/contracts/actions.ts'

interface ActionHistoryProps {
  t: TextFn
  receipts: ReaderActionReceipt[]
  busyId: string | null
  onUndo: (receiptId: string) => Promise<void> | void
  onRefresh: () => Promise<void> | void
  onClose: () => void
}

/** Receipt list as a modal; the main reader uses the side drawer instead. */
export function ActionHistory({ t, receipts, busyId, onUndo, onRefresh, onClose }: ActionHistoryProps) {
  return h(Modal, {
    open: true,
    onClose,
    closeLabel: t('close'),
    title: t('actionHistory'),
    headless: true,
    className: 'dsh-readpilot-action-history',
  },
  h('header', { className: 'dsh-readpilot-action-history-head' },
    h('div', { className: 'dsh-readpilot-action-history-heading' },
      h('h3', null, t('actionHistory')),
      h('p', null, t('actionHistoryHint'))),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-secondary dsh-readpilot-action-history-refresh',
      onClick: () => void onRefresh(),
    }, t('refresh'))),
  receipts.length === 0
    ? h('div', { className: 'dsh-readpilot-action-history-empty' }, t('actionHistoryEmpty'))
    : h('div', { className: 'dsh-readpilot-action-history-list' },
      receipts.map(receipt => h(ReceiptRow, { key: receipt.id, t, receipt, busyId, onUndo }))),
  h('footer', { className: 'dsh-readpilot-action-history-footer' },
    h('button', { type: 'button', className: 'dsh-readpilot-secondary', onClick: onClose }, t('close'))))
}
