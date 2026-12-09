import { h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import { ReceiptRow } from './receipt-row.ts'
import type { TextFn } from '../../lib/types.ts'
import type { ReaderActionReceipt } from '../../../shared/contracts/actions.ts'
import type { CompanionSessionSummary } from '../../../shared/contracts/companion.ts'

interface ActionDrawerProps {
  t: TextFn
  receipts: ReaderActionReceipt[]
  busyId: string | null
  sessions?: CompanionSessionSummary[]
  onUndo: (receiptId: string) => Promise<void> | void
  onRefresh: () => Promise<void> | void
  onClose: () => void
}

export interface ReceiptSessionGroup {
  key: string
  label: string
  receipts: ReaderActionReceipt[]
}

/**
 * 按 Agent 会话分组：回执列表本身按时间倒序，因此最近写入的会话排在前面，
 * 组内也保持倒序。没有会话 id 的回执（用户自己的写操作、旧记录）归入未知会话。
 */
export function groupReceiptsBySession(
  t: TextFn,
  receipts: readonly ReaderActionReceipt[],
  sessions: readonly CompanionSessionSummary[] = [],
): ReceiptSessionGroup[] {
  const titles = new Map(sessions.map(session => [session.sessionId, session.title]))
  const groups = new Map<string, ReceiptSessionGroup>()
  for (const receipt of receipts) {
    const sessionId = receipt.sessionId ?? ''
    const key = sessionId || 'unknown'
    const group = groups.get(key)
    if (group) {
      group.receipts.push(receipt)
      continue
    }
    groups.set(key, {
      key,
      label: sessionId ? (titles.get(sessionId) || sessionId) : t('actionHistorySessionUnknown'),
      receipts: [receipt],
    })
  }
  return [...groups.values()]
}

/** Side drawer listing agent receipts grouped by session; it overlays the book without reflowing it. */
export function ActionDrawer({ t, receipts, busyId, sessions, onUndo, onRefresh, onClose }: ActionDrawerProps) {
  const groups = groupReceiptsBySession(t, receipts, sessions)
  return h('aside', {
    className: 'dsh-readpilot-action-drawer',
    role: 'complementary',
    'aria-label': t('actionHistory'),
  },
  h('header', { className: 'dsh-readpilot-action-drawer-head' },
    h('div', { className: 'dsh-readpilot-action-drawer-heading' },
      h('h3', null, t('actionHistory')),
      h('p', null, t('actionHistoryHint'))),
    h('div', { className: 'dsh-readpilot-action-drawer-actions' },
      h('button', {
        type: 'button',
        className: 'dsh-readpilot-secondary',
        onClick: () => void onRefresh(),
      }, t('refresh')),
      h('button', {
        type: 'button',
        className: 'dsh-readpilot-icon-action',
        title: t('close'),
        'aria-label': t('close'),
        onClick: onClose,
      }, h(Icon, { name: 'close' })))),
  groups.length === 0
    ? h('div', { className: 'dsh-readpilot-action-drawer-empty' }, t('actionHistoryEmpty'))
    : h('div', { className: 'dsh-readpilot-action-drawer-list' },
      groups.map(group => h('section', {
        key: group.key,
        className: 'dsh-readpilot-action-drawer-group',
      },
      h('div', { className: 'dsh-readpilot-action-drawer-group-head' },
        h('span', { className: 'dsh-readpilot-action-drawer-session' }, group.label),
        h('span', { className: 'dsh-readpilot-action-drawer-count' }, String(group.receipts.length))),
      group.receipts.map(receipt => h(ReceiptRow, { key: receipt.id, t, receipt, busyId, onUndo }))))))
}
