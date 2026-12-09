import type { HostShortcutAction } from './shortcuts.ts'
import type { TextFn } from '../../lib/types.ts'

/** Commands the Host registered; the panel only handles keys the Host did not. */
export const hostShortcutActions = new Set<HostShortcutAction>()

export type HostShortcutFailureReason = 'no-service' | 'rejected'

export interface HostShortcutFailure {
  reason: HostShortcutFailureReason
  /** Text the Host reported when it refused the command; empty when it reported none. */
  detail: string
}

/** Commands the Host did not register, so the panel and the help can say they are unavailable. */
export const hostShortcutFailures = new Map<HostShortcutAction, HostShortcutFailure>()

export function recordHostShortcutFailure(action: HostShortcutAction, failure: HostShortcutFailure): void {
  hostShortcutFailures.set(action, failure)
}

export function clearHostShortcutFailure(action: HostShortcutAction): void {
  hostShortcutFailures.delete(action)
}

export let readerShortcutBridge: { search: () => void; bookmark: () => void } | null = null

export function setReaderShortcutBridge(value: { search: () => void; bookmark: () => void } | null): void {
  readerShortcutBridge = value
}

/** One line per Host command that failed to register, for the help manual. */
export function hostShortcutFailureLines(t: TextFn): string[] {
  return [...hostShortcutFailures].map(([action, failure]) => {
    const label = t(action === 'search' ? 'shortcutCmdHostSearch' : 'shortcutCmdHostBookmark')
    const reason = t(failure.reason === 'no-service' ? 'shortcutHostNoService' : 'shortcutHostRejected')
    return failure.detail ? `${label}：${reason}（${failure.detail}）` : `${label}：${reason}`
  })
}
