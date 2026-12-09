import { React } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import { notify } from '../common/feedback.ts'
import { announceAgentReceipts, markReceiptsAnnounced } from './agent-receipts.ts'
import { useIdlePoll } from '../companion/idle-poll.ts'
import type { CallRpc, TextFn } from '../../lib/types.ts'
import type { ReaderActionReceipt } from '../../../shared/contracts/actions.ts'

/** 连续多次回执没有变化后放慢到的上限；一旦有变化立刻回到基础间隔。 */
const RECEIPTS_IDLE_CAP_MS = 10_000

interface ActionReceiptOptions {
  call: CallRpc
  bookId?: string | null
  onUndone?: () => Promise<void> | void
  intervalMs?: number
  /** 轮询总开关；关闭时停止轮询，重新打开时立刻补一次。 */
  active?: boolean
  /** 传入后，新回执通过统一反馈层提示并带撤销；侧栏阅读器不传，只列历史。 */
  t?: TextFn
}

/** Poll recent agent receipts for the operation history drawer. */
export function useActionReceipts({ call, bookId, onUndone, intervalMs = 2000, active = true, t }: ActionReceiptOptions) {
  const [receipts, setReceipts] = React.useState<ReaderActionReceipt[]>([])
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const undoneRef = React.useRef(onUndone)
  undoneRef.current = onUndone
  const undoRef = React.useRef<(receiptId: string) => Promise<void>>(async () => {})
  const primedRef = React.useRef<string | null | undefined>(undefined)
  const lastKeyRef = React.useRef<string | null>(null)

  const load = React.useCallback(async (): Promise<boolean> => {
    try {
      const value = await call('readerReceipts', {
        action: 'list',
        ...(bookId ? { bookId } : {}),
        limit: 50,
      })
      const list: ReaderActionReceipt[] = Array.isArray(value.receipts) ? value.receipts : []
      const key = list.map(receipt => `${receipt.id}:${receipt.undoneAt ?? ''}`).join('|')
      const changed = key !== lastKeyRef.current
      lastKeyRef.current = key
      setReceipts(list)
      if (!t) return changed
      // 首次加载只登记已有回执，避免打开阅读器时把有效期内的旧操作全部提示一遍。
      if (primedRef.current !== bookId) {
        markReceiptsAnnounced(list)
        primedRef.current = bookId
        return changed
      }
      announceAgentReceipts(t, list, receiptId => undoRef.current(receiptId))
      return changed
    } catch {
      // Old Host builds may not expose receipts; keep the panel empty.
      return true
    }
  }, [bookId, call, t])

  useIdlePoll({ active, baseMs: intervalMs, idleCapMs: RECEIPTS_IDLE_CAP_MS, tick: load })

  const undo = React.useCallback(async (receiptId: string) => {
    if (busyId) return
    setBusyId(receiptId)
    try {
      await call('readerReceipts', { action: 'undo', receiptId })
      await undoneRef.current?.()
      await load()
    } catch (error) {
      console.warn('dsh-readpilot: undo failed', error)
      if (t) {
        notify({
          tone: 'error',
          message: `${t('error.undo-failed')}${t('errorSeparator')}${messageOf(error, t)}`,
        })
      }
    } finally {
      setBusyId(null)
    }
  }, [busyId, call, load, t])
  undoRef.current = undo

  return { receipts, busyId, undo, refresh: load }
}
