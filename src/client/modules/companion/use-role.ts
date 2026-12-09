import { React } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import { useIdlePoll } from './idle-poll.ts'
import type { CallRpc, TextFn } from '../../lib/types.ts'
import type { RoleScope, RoleSource, RoleState } from '../../../shared/contracts/role.ts'

/** 角色状态的基础轮询间隔：伴读面板或设置抽屉打开且面板可见时生效。 */
const POLL_BASE_MS = 5000
/** 连续多次无变化后放慢到的上限；一旦有变化立刻回到基础间隔。 */
const POLL_IDLE_CAP_MS = 20000

interface RoleOptions {
  call: CallRpc
  t: TextFn
  activeBookId: string | null
  active: boolean
}

export interface RoleControlState {
  status: RoleState | null
  loading: boolean
  error: string
  busy: boolean
  refresh: () => Promise<void>
  /** 胶囊关闭前记下当时生效的来源，重新开启时据此恢复。 */
  rememberSource: (source: RoleSource) => void
  /** 关闭前生效的来源；从未关过自定义角色时为 null。 */
  rememberedSource: () => RoleSource | null
  setEnabled: (enabled: boolean) => Promise<void>
  setBookEnabled: (enabled: boolean) => Promise<void>
  saveCard: (scope: RoleScope, text: string) => Promise<void>
  restoreHistory: (scope: RoleScope, id: string) => Promise<void>
  removeHistory: (scope: RoleScope, id: string) => Promise<void>
  clearHistory: (scope: RoleScope) => Promise<void>
  undo: (scope: RoleScope) => Promise<void>
  clear: (scope: RoleScope) => Promise<void>
}

export function useRole({ call, t, activeBookId, active }: RoleOptions): RoleControlState {
  const [status, setStatus] = React.useState<RoleState | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const bookRef = React.useRef<string | null>(activeBookId)
  const lastRef = React.useRef<string | null>(null)
  const sourceRef = React.useRef<RoleSource | null>(null)

  React.useEffect(() => {
    bookRef.current = activeBookId
    lastRef.current = null
    sourceRef.current = null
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
      const value = await call('role.status', { bookId })
      const next = value as RoleState
      if (bookRef.current !== bookId) return true
      const serialized = JSON.stringify(next)
      const changed = serialized !== lastRef.current
      lastRef.current = serialized
      setStatus(next)
      return changed
    } catch (cause) {
      if (bookRef.current === bookId) setError(`${t('roleFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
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
      const value = await (call as any)(`role.${action}`, { ...payload, bookId })
      if (bookRef.current === bookId) setStatus(value as RoleState)
    } catch (cause) {
      if (bookRef.current === bookId) setError(`${t('roleFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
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
    rememberSource: source => { sourceRef.current = source },
    rememberedSource: () => sourceRef.current,
    setEnabled: enabled => run('setEnabled', { enabled }),
    setBookEnabled: enabled => run('setBookEnabled', { enabled }),
    saveCard: (scope, text) => run('write', { scope, text }),
    restoreHistory: (scope, id) => run('historyRestore', { scope, id }),
    removeHistory: (scope, id) => run('historyRemove', { scope, id }),
    clearHistory: scope => run('historyClear', { scope }),
    undo: scope => run('undo', { scope }),
    clear: scope => run('clear', { scope }),
  }
}
