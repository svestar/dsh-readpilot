import { React } from '../../runtime.ts'
import type { CallRpc } from '../../lib/types.ts'
import type { ReaderAction, ReaderActionType } from '../../../shared/contracts/actions.ts'

const ACTION_TYPES: ReaderActionType[] = ['goto', 'open_panel', 'select', 'notesRefresh', 'libraryRefresh']
/** 已挂载并轮询的主阅读器数；侧栏只在没有主阅读器时接管导航动作。 */
let mainReaders = 0

interface ReaderActionOptions {
  call: CallRpc
  bookId?: string | null
  types?: ReaderActionType[]
  onAction: (action: ReaderAction) => Promise<void> | void
  intervalMs?: number
  /** 侧栏行动作只在主阅读器未挂载时轮询导航；默认是主阅读器。 */
  role?: 'main' | 'sidebar'
}

/** Poll and execute queued agent actions for the mounted reader. */
export function useReaderActions({ call, bookId, types = ACTION_TYPES, onAction, intervalMs = 1000, role }: ReaderActionOptions) {
  const handlerRef = React.useRef(onAction)
  handlerRef.current = onAction
  const busyRef = React.useRef(false)
  const failuresRef = React.useRef(0)
  const disabledRef = React.useRef(false)
  const warnedRef = React.useRef(false)
  const consumer = role ?? (types.includes('select') ? 'main' : 'sidebar')

  React.useEffect(() => {
    if (consumer !== 'main') return
    mainReaders += 1
    return () => { mainReaders -= 1 }
  }, [consumer])

  React.useEffect(() => {
    let stopped = false
    failuresRef.current = 0
    disabledRef.current = false
    warnedRef.current = false
    busyRef.current = false
    const run = async () => {
      if (stopped || busyRef.current || disabledRef.current) return
      busyRef.current = true
      try {
        // 主阅读器挂载时由它负责导航（含跨书 openResource），侧栏只刷新自己书的笔记。
        const availableTypes = consumer === 'sidebar' && mainReaders > 0
          ? types.filter(type => type !== 'goto' && type !== 'open_panel')
          : types
        const actionTypes = bookId ? availableTypes : availableTypes.filter(type => type !== 'notesRefresh')
        const value = await call('readerActions', {
          action: 'take',
          types: actionTypes,
          ...(bookId ? { bookId } : {}),
        })
        failuresRef.current = 0
        const acknowledge = async (
          action: ReaderAction,
          state: 'succeeded' | 'failed',
          message?: string,
          retryable = true,
        ) => {
          try {
            await call('readerActions', {
              action: 'ack',
              actionId: action.id,
              state,
              attempt: action.attempts,
              ...(state === 'failed' ? { error: message, retryable } : {}),
            })
          } catch (error) {
            console.warn('dsh-readpilot: reader action ack failed', action.type, error)
          }
        }
        for (const action of value.actions ?? []) {
          if (stopped) return
          try {
            await handlerRef.current(action)
            await acknowledge(action, 'succeeded')
          } catch (error) {
            console.warn('dsh-readpilot: reader action failed', action.type, error)
            const retryable = !(error && typeof error === 'object' && (error as { retryable?: boolean }).retryable === false)
            await acknowledge(
              action,
              'failed',
              error instanceof Error ? error.message : String(error),
              retryable,
            )
          }
        }
      } catch (error) {
        failuresRef.current += 1
        if (!warnedRef.current) {
          console.warn('dsh-readpilot: reader action poll failed', error)
          warnedRef.current = true
        }
        if (failuresRef.current >= 5) disabledRef.current = true
      } finally {
        busyRef.current = false
      }
    }
    const timer = setInterval(() => void run(), intervalMs)
    // 等到同一次提交的所有 effect 完成（主阅读器挂载计数已更新）再发起首次轮询。
    void Promise.resolve().then(() => run())
    return () => {
      stopped = true
      busyRef.current = false
      clearInterval(timer)
    }
  }, [bookId, call, consumer, intervalMs, types])
}
