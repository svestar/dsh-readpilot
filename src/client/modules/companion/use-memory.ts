import { React } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import { useIdlePoll } from './idle-poll.ts'
import type { CallRpc, TextFn } from '../../lib/types.ts'
import type { BookMemoryState, MemoryMode } from '../../../shared/contracts/companion.ts'
import type { MemoryScope } from '../../../shared/contracts/memory.ts'
import type { MemoryView } from './MemoryPanel.ts'

/** 记忆状态的基础轮询间隔：伴读面板或设置抽屉打开且面板可见时生效。 */
const POLL_BASE_MS = 5000
/** 连续多次无变化后放慢到的上限；一旦有变化立刻回到基础间隔。 */
const POLL_IDLE_CAP_MS = 20000

interface MemoryOptions {
  call: CallRpc
  t: TextFn
  activeBookId: string | null
  active: boolean
}

export interface MemoryState {
  status: MemoryView | null
  loading: boolean
  error: string
  busy: boolean
  refresh: () => Promise<void>
  setMode: (mode: MemoryMode) => Promise<void>
  setBookState: (state: BookMemoryState) => Promise<void>
  /** 只改本书是否使用全局记忆，不动全局开关。 */
  setBookReader: (state: BookMemoryState) => Promise<void>
  /** 跟随全局时清掉本书两处覆盖；自定义时按当前生效值写入。 */
  setBookFollow: (follow: boolean) => Promise<void>
  saveCard: (scope: MemoryScope, text: string) => Promise<void>
  restoreHistory: (scope: MemoryScope, id: string) => Promise<void>
  removeHistory: (scope: MemoryScope, id: string) => Promise<void>
  clearHistory: (scope: MemoryScope) => Promise<void>
  undo: (scope: MemoryScope) => Promise<void>
  clear: (scope: MemoryScope) => Promise<void>
}

export function useMemory({ call, t, activeBookId, active }: MemoryOptions): MemoryState {
  const [status, setStatus] = React.useState<MemoryView | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const bookRef = React.useRef<string | null>(activeBookId)
  const lastRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    bookRef.current = activeBookId
    lastRef.current = null
    setStatus(null)
    setError('')
  }, [activeBookId])

  const load = React.useCallback(async (): Promise<boolean> => {
    if (!activeBookId) {
      setStatus(null)
      return true
    }
    const bookId = activeBookId
    setLoading(true)
    setError('')
    try {
      const value = await call('memory.status', { bookId })
      const next = value as MemoryView
      if (bookRef.current !== bookId) return true
      const serialized = JSON.stringify(next)
      const changed = serialized !== lastRef.current
      lastRef.current = serialized
      setStatus(next)
      return changed
    } catch (cause) {
      if (bookRef.current === bookId) setError(`${t('memoryFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
      // 失败按有变化处理，保持基础间隔以便尽快重试。
      return true
    } finally {
      setLoading(false)
    }
  }, [activeBookId, call, t])

  useIdlePoll({ active: Boolean(activeBookId) && active, baseMs: POLL_BASE_MS, idleCapMs: POLL_IDLE_CAP_MS, tick: load })

  const run = React.useCallback(async (action: string, payload: Record<string, unknown> = {}) => {
    if (!activeBookId || busy) return
    const bookId = activeBookId
    setBusy(true)
    setError('')
    try {
      const value = await (call as any)(`memory.${action}`, { ...payload, bookId })
      if (bookRef.current === bookId) setStatus(value as MemoryView)
    } catch (cause) {
      if (bookRef.current === bookId) setError(`${t('memoryFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
    } finally {
      setBusy(false)
    }
  }, [activeBookId, busy, call, t])

  return {
    status,
    loading,
    error,
    busy,
    refresh: () => run('status'),
    setMode: mode => run('setMode', { mode }),
    setBookState: state => run('setBook', { state }),
    setBookReader: state => run('setBookReader', { state }),
    setBookFollow: follow => run('setBookFollow', { follow }),
    saveCard: (scope, text) => run('write', { scope, text }),
    restoreHistory: (scope, id) => run('historyRestore', { scope, id }),
    removeHistory: (scope, id) => run('historyRemove', { scope, id }),
    clearHistory: scope => run('historyClear', { scope }),
    undo: scope => run('undo', { scope }),
    clear: scope => run('clear', { scope }),
  }
}
