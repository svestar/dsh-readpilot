import { React } from '../../runtime.ts'
import type { StateSetter } from '../../runtime.ts'
import type { CallRpc, Snapshot, TextFn } from '../../lib/types.ts'
import type { CompanionSettings, MemoryMode } from '../../../shared/contracts/companion.ts'
import { messageOf } from '../../lib/helpers.ts'

interface CompanionGlobalOptions {
  call: CallRpc
  t: TextFn
  snapshot: Snapshot | null
  setSnapshot: StateSetter<Snapshot | null>
}

export function useCompanionGlobal({ call, t, snapshot, setSnapshot }: CompanionGlobalOptions) {
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')

  const run = React.useCallback(async <T,>(
    action: () => Promise<T>,
    apply: (companion: CompanionSettings, result: T) => CompanionSettings,
  ) => {
    setBusy(true)
    setError('')
    try {
      const result = await action()
      setSnapshot(previous => previous
        ? { ...previous, companion: apply(previous.companion, result) }
        : previous)
    } catch (cause) {
      setError(`${t('companionSettingsFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
    } finally {
      setBusy(false)
    }
  }, [setSnapshot, t])

  const setNotesGlobal = React.useCallback((enabled: boolean) =>
    run(() => call('setNotesGlobal', { enabled }), (companion, result: any) => ({
      ...companion,
      notesGlobal: result.enabled,
    })), [call, run])

  const setMemoryMode = React.useCallback((mode: MemoryMode) =>
    run(() => call('memory', { action: 'setMode', mode }), (companion, result: any) => ({
      ...companion,
      memory: { ...companion.memory, mode: result.mode },
    })), [call, run])

  const setRoleEnabled = React.useCallback((enabled: boolean) =>
    run(() => call('role', { action: 'setEnabled', enabled }), (companion, result: any) => ({
      ...companion,
      roles: { ...companion.roles, enabled: result.enabled },
    })), [call, run])

  const setRolePlayPrompt = React.useCallback((enabled: boolean) =>
    run(() => call('role', { action: 'setPlayPrompt', enabled }), (companion, result: any) => ({
      ...companion,
      roles: { ...companion.roles, playPrompt: result.playPrompt },
    })), [call, run])

  const toggleAutoApply = React.useCallback(() => {
    const enabled = !(snapshot?.companion?.autoApplyNotes ?? false)
    return run(() => call('setAutoApplyNotes', { enabled }), (companion, result: any) => ({
      ...companion,
      autoApplyNotes: result.enabled,
    }))
  }, [call, run, snapshot?.companion?.autoApplyNotes])

  return { busy, error, setNotesGlobal, setMemoryMode, setRoleEnabled, setRolePlayPrompt, toggleAutoApply }
}
