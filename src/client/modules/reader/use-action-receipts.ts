import { React } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import { dismissFeedback, notify } from '../common/feedback.ts'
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
  const [receipts, setReceipts] = React.useState<{ bookId: string | null | undefined; items: ReaderActionReceipt[] }>({
    bookId,
    items: [],
  })
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const undoneRef = React.useRef(onUndone)
  undoneRef.current = onUndone
  const undoRef = React.useRef<(receiptId: string) => Promise<void>>(async () => {})
  const announcedRef = React.useRef<number[]>([])
  const primedRef = React.useRef<string | null | undefined>(undefined)
  const lastKeyRef = React.useRef<string | null>(null)
  const requestRef = React.useRef(0)
  const mountedRef = React.useRef(true)
  const currentBookRef = React.useRef(bookId)
  currentBookRef.current = bookId
  const busyVersionRef = React.useRef(0)
  const visibleReceipts = receipts.bookId === bookId ? receipts.items : []
  const visibleBusyId = receipts.bookId === bookId ? busyId : null

  const load = React.useCallback(async (): Promise<boolean> => {
    if (!mountedRef.current) return true
    const request = requestRef.current + 1
    requestRef.current = request
    try {
      const value = await call('readerReceipts', {
        action: 'list',
        ...(bookId ? { bookId } : {}),
        limit: 50,
      })
      if (!mountedRef.current || request !== requestRef.current || currentBookRef.current !== bookId) return true
      const list: ReaderActionReceipt[] = Array.isArray(value.receipts) ? value.receipts : []
      const key = list.map(receipt => `${receipt.id}:${receipt.undoneAt ?? ''}`).join('|')
      const changed = key !== lastKeyRef.current
      lastKeyRef.current = key
      setReceipts({ bookId, items: list })
      if (!t) return changed
      // 首次加载只登记已有回执，避免打开阅读器时把有效期内的旧操作全部提示一遍。
      if (primedRef.current !== bookId) {
        markReceiptsAnnounced(list)
        primedRef.current = bookId
        return changed
      }
      const notified = announceAgentReceipts(t, list, receiptId => undoRef.current(receiptId))
      announcedRef.current.push(...notified)
      return changed
    } catch {
      // Old Host builds may not expose receipts; keep the panel empty.
      return true
    }
  }, [bookId, call, t])

  React.useEffect(() => {
    mountedRef.current = true
    requestRef.current += 1
    primedRef.current = undefined
    lastKeyRef.current = null
    busyVersionRef.current += 1
    setReceipts(previous => previous.bookId === bookId && previous.items.length === 0 ? previous : { bookId, items: [] })
    setBusyId(previous => previous === null ? previous : null)
    return () => {
      mountedRef.current = false
      requestRef.current += 1
      busyVersionRef.current += 1
      for (const id of announcedRef.current) dismissFeedback(id)
      announcedRef.current = []
    }
  }, [bookId])

  const hasBook = typeof bookId === 'string' && bookId.length > 0
  useIdlePoll({ active: active && hasBook, baseMs: intervalMs, idleCapMs: RECEIPTS_IDLE_CAP_MS, tick: load, resetKey: bookId })

  const undo = React.useCallback(async (receiptId: string) => {
    if (!mountedRef.current || !bookId || visibleBusyId) return
    const undoVersion = busyVersionRef.current + 1
    busyVersionRef.current = undoVersion
    setBusyId(receiptId)
    try {
      await call('readerReceipts', { action: 'undo', receiptId, bookId })
      if (!mountedRef.current || currentBookRef.current !== bookId) return
      await undoneRef.current?.()
      await load()
    } catch (error) {
      if (!mountedRef.current || currentBookRef.current !== bookId) return
      console.warn('dsh-readpilot: undo failed', error)
      if (t) {
        notify({
          tone: 'error',
          message: `${t('error.undo-failed')}${t('errorSeparator')}${messageOf(error, t)}`,
        })
      }
    } finally {
      if (mountedRef.current && busyVersionRef.current === undoVersion) setBusyId(null)
    }
  }, [bookId, call, load, t, visibleBusyId])
  undoRef.current = undo

  return { receipts: visibleReceipts, busyId: visibleBusyId, undo, refresh: load }
}
