import { React } from '../../runtime.ts'
import type { CallRpc, TextFn } from '../../lib/types.ts'
import { messageOf } from '../../lib/helpers.ts'
import type {
  PrivacyClearResult,
  PrivacyClearTarget,
  PrivacyState,
} from '../../../shared/contracts/privacy.ts'

export interface PrivacyController {
  state: PrivacyState | null
  busy: boolean
  error: string
  load(): Promise<void>
  consent(granted: boolean): Promise<void>
  setSemantic(enabled: boolean): Promise<void>
  clear(target: PrivacyClearTarget): Promise<PrivacyClearResult | null>
}

/** Host-recorded consent and cache controls for every outbound AI capability. */
export function usePrivacy(call: CallRpc, t: TextFn): PrivacyController {
  const [state, setState] = React.useState<PrivacyState | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')

  const load = React.useCallback(async () => {
    try {
      setState(await call('privacyState'))
      setError('')
    } catch (cause) {
      setError(messageOf(cause, t))
    }
  }, [call, t])

  React.useEffect(() => {
    void load()
  }, [load])

  const run = React.useCallback(async (task: () => Promise<PrivacyState | void>) => {
    setBusy(true)
    setError('')
    try {
      const next = await task()
      if (next) setState(next)
    } catch (cause) {
      setError(messageOf(cause, t))
    } finally {
      setBusy(false)
    }
  }, [t])

  const consent = React.useCallback(async (granted: boolean) => {
    await run(async () => await call('privacyConsent', { capability: 'semantic-search', granted }))
  }, [call, run])

  const setSemantic = React.useCallback(async (enabled: boolean) => {
    await run(async () => await call('privacySetSemantic', { enabled }))
  }, [call, run])

  const clear = React.useCallback(async (target: PrivacyClearTarget): Promise<PrivacyClearResult | null> => {
    setBusy(true)
    setError('')
    try {
      const result = await call('privacyClear', { target }) as PrivacyClearResult
      await load()
      return result
    } catch (cause) {
      setError(messageOf(cause, t))
      return null
    } finally {
      setBusy(false)
    }
  }, [call, load, t])

  return { state, busy, error, load, consent, setSemantic, clear }
}