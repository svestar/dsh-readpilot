import { React } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import { useLibraryActions } from '../library/use-library-actions.ts'
import { currentReaderScreen, rememberReaderScreen } from './screen.ts'
import type { CallRpc, Screen, Snapshot, TextFn } from '../../lib/types.ts'

let cachedSnapshot: Snapshot | null = null

/** Snapshot, screen and refresh lifecycle for the reader panel. */
export function useReaderState({ call, t }: { call: CallRpc; t: TextFn }) {
  const [snapshot, setSnapshot] = React.useState<Snapshot | null>(cachedSnapshot)
  const [screenState, setScreenState] = React.useState<Screen>(currentReaderScreen)
  const setScreen = React.useCallback((next: Screen | ((previous: Screen) => Screen)) => {
    if (typeof next === 'function') {
      setScreenState(previous => {
        const value = next(previous)
        rememberReaderScreen(value)
        return value
      })
      return
    }
    rememberReaderScreen(next)
    setScreenState(next)
  }, [])
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')

  const load = React.useCallback(async (endpoint: 'state' | 'rescan') => {
    setBusy(true)
    setError('')
    try {
      let value: Snapshot | null = null
      try {
        value = await call(endpoint)
      } catch {
        // The first request can arrive while the Host connection is still warming up.
        await new Promise(resolve => setTimeout(resolve, 300))
        value = await call(endpoint)
      }
      if (!value || typeof value !== 'object') {
        const error = new Error('阅读器状态为空') as Error & { code: string }
        error.code = 'client-invalid-state'
        throw error
      }
      cachedSnapshot = value
      setSnapshot(value)
    } catch (cause) {
      setError(`${t('loadFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
    } finally {
      setBusy(false)
    }
  }, [call, t])

  const refresh = React.useCallback(() => load('state'), [load])
  /** 手动刷新走宿主 `rescan`：立即重扫书库并清理派生缓存，不用 30 秒扫描缓存。 */
  const rescan = React.useCallback(() => load('rescan'), [load])

  React.useEffect(() => {
    cachedSnapshot = snapshot
  }, [snapshot])

  React.useEffect(() => {
    void refresh()
  }, [refresh])

  const libraryActions = useLibraryActions(call, setSnapshot)

  return {
    snapshot,
    setSnapshot,
    screen: screenState,
    setScreen,
    busy,
    setBusy,
    error,
    setError,
    refresh,
    rescan,
    ...libraryActions,
  }
}
