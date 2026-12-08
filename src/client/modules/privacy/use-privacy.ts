import { React } from '../../runtime.ts'
import type { CallRpc, TextFn } from '../../lib/types.ts'
import { messageOf } from '../../lib/helpers.ts'
import type {
  PrivacyClearResult,
  PrivacyClearTarget,
  PrivacySetSemanticConfigInput,
  PrivacyState,
} from '../../../shared/contracts/privacy.ts'

export interface PrivacyController {
  state: PrivacyState | null
  busy: boolean
  error: string
  load(): Promise<void>
  consent(granted: boolean): Promise<void>
  setSemantic(enabled: boolean): Promise<void>
  setConfig(config: PrivacySetSemanticConfigInput): Promise<void>
  buildIndex(): Promise<void>
  cancelBuild(): Promise<void>
  clear(target: PrivacyClearTarget): Promise<PrivacyClearResult | null>
}

/** Host-recorded consent, provider configuration and cache controls. */
export function usePrivacy(call: CallRpc, t: TextFn): PrivacyController {
  const [state, setState] = React.useState<PrivacyState | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const buildRunning = state?.indexBuild.running === true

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

  React.useEffect(() => {
    if (!buildRunning) return
    const timer = setInterval(() => { void load() }, 1000)
    return () => clearInterval(timer)
  }, [buildRunning, load])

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

  const setConfig = React.useCallback(async (config: PrivacySetSemanticConfigInput) => {
    await run(async () => await call('privacySetSemanticConfig', config))
  }, [call, run])

  const buildIndex = React.useCallback(async () => {
    await run(async () => await call('semanticBuildIndex'))
  }, [call, run])

  const cancelBuild = React.useCallback(async () => {
    await run(async () => await call('semanticCancelBuild'))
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

  return { state, busy, error, load, consent, setSemantic, setConfig, buildIndex, cancelBuild, clear }
}