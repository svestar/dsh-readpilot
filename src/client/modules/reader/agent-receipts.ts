import { notify } from '../common/feedback.ts'
import type { ReaderActionReceipt } from '../../../shared/contracts/actions.ts'
import type { TextFn } from '../../lib/types.ts'

/**
 * Agent 写操作回执的通知。
 *
 * 回执由 Host 记录、阅读器轮询发现；每条新回执转成同一反馈层的一条提示，
 * 撤销复用既有回执撤销接口，不新增通知通道与 RPC。已提示过的回执 id 记在模块级
 * 集合里，主面板与侧栏阅读器同时挂载时也只提示一次。
 */

const announced = new Set<string>()

/** 登记已有回执但不提示，用于打开阅读器时的首次加载。 */
export function markReceiptsAnnounced(receipts: readonly ReaderActionReceipt[]): void {
  for (const receipt of receipts) announced.add(receipt.id)
}

export function announceAgentReceipts(
  t: TextFn,
  receipts: readonly ReaderActionReceipt[],
  undo: (receiptId: string) => Promise<void> | void,
): number[] {
  const notified: number[] = []
  // 列表按时间倒序，旧的先提示，最新的留在最下面。
  for (const receipt of [...receipts].reverse()) {
    if (announced.has(receipt.id)) continue
    announced.add(receipt.id)
    if (receipt.undoneAt) continue
    const id = notify({
      tone: 'success',
      message: `${t('agentActionNotice')}${receipt.summary}`,
      ...(receipt.undoable
        ? { action: { label: t('undo'), run: () => undo(receipt.id) } }
        : {}),
    })
    notified.push(id)
  }
  return notified
}
