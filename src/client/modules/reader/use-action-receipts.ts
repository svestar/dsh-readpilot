import { React } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import { notify } from '../common/feedback.ts'
import { announceAgentReceipts, markReceiptsAnnounced } from './agent-receipts.ts'
import type { CallRpc, TextFn } from '../../lib/types.ts'
import type { ReaderActionReceipt } from '../../../shared/contracts/actions.ts'

interface ActionReceiptOptions {
  call: CallRpc
  bookId?: string | null
  onUndone?: () => Promise<void> | void
  intervalMs?: number
  /** 传入后，新回执通过统一反馈层提示并带撤销；侧栏阅读器不传，只列历史。 */
  t?: TextFn
}

/** Poll recent agent receipts for the operation history drawer. */
export function useActionReceipts({ call, bookId, onUndone, intervalMs = 2000, t }: ActionReceiptOptions) {
  const [receipts, setReceipts] = React.useState<ReaderActionReceipt[]>([])
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const undoneRef = React.useRef(onUndone)
  undoneRef.current = onUndone
  const undoRef = React.useRef<(receiptId: string) => Promise<void>>(async () => {})
  const primedRef = React.useRef<string | null | undefined>(undefined)

  const load = React.useCallback(async () => {
    try {
      const value = await call('readerReceipts', {
        action: 'list',
        ...(bookId ? { bookId } : {}),
        limit: 50,
      })
      const list: ReaderActionReceipt[] = Array.isArray(value.receipts) ? value.receipts : []
      setReceipts(list)
      if (!t) return
      // 首次加载只登记已有回执，避免打开阅读器时把有效期内的旧操作全部提示一遍。
      if (primedRef.current !== bookId) {
        markReceiptsAnnounced(list)
        primedRef.current = bookId
        return
      }
      announceAgentReceipts(t, list, receiptId => undoRef.current(receiptId))
    } catch {
      // Old Host builds may not expose receipts; keep the panel empty.
    }
  }, [bookId, call, t])

  React.useEffect(() => {
    let stopped = false
    const tick = () => {
      if (!stopped) void load()
    }
    void load()
    const timer = window.setInterval(tick, intervalMs)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [intervalMs, load])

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
