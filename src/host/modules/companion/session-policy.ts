import type { HostContext } from '../../types.ts'
import { ReaderError } from '../../lib/errors.ts'

export interface CompanionPolicyOptions {
  ctx?: HostContext
  readOnlySessions: Set<string>
}

export function createCompanionPolicy({ ctx, readOnlySessions }: CompanionPolicyOptions) {
  return async function setCompanionPolicy({ sessionId }: { sessionId?: unknown } = {}): Promise<{ sessionId: string; mode: string | null; applied: boolean }> {
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 160) {
      throw new ReaderError('invalid-session', '会话 ID 必须是字符串')
    }
    const sessions = ctx?.get('sessions')
    const session = sessions && typeof sessions.get === 'function' ? sessions.get(sessionId) : undefined
    if (!session || typeof session.append !== 'function') {
      return { sessionId, mode: null, applied: false }
    }
    if (readOnlySessions.has(sessionId)) {
      return { sessionId, mode: 'read-only', applied: false }
    }
    // Prefer the permission preset so sandbox and approval stay in sync. A raw
    // sandbox override can leave approval at `never`, which DSH reports as
    // "custom" instead of "read-only".
    const presets = ctx?.get('permissionPresets')
    if (presets && typeof presets.set === 'function') {
      try {
        presets.set(session, 'read-only')
        readOnlySessions.add(sessionId)
        return { sessionId, mode: 'read-only', applied: true }
      } catch {
        // Older hosts without the read-only preset fall back to the raw event.
      }
    }
    const policy = ctx?.get('sandboxPolicy')
    const current = policy && typeof policy.overrideOf === 'function' ? policy.overrideOf(session) : undefined
    if (current === 'read-only') {
      readOnlySessions.add(sessionId)
      return { sessionId, mode: 'read-only', applied: false }
    }
    session.append('sandbox/mode', { mode: 'read-only' })
    readOnlySessions.add(sessionId)
    return { sessionId, mode: 'read-only', applied: true }
  }
}
