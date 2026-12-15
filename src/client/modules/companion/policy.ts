import type { CallRpc } from '../../lib/types.ts'

/** Apply read-only once, after a companion session is newly created. */
export async function applyCompanionPolicy(call: CallRpc, sessionId: string, reference: any): Promise<void> {
  try {
    await reference.ready
    await call('companionPolicy', { sessionId })
  } catch {
    // Policy setup is best effort; the session remains usable.
  }
}
