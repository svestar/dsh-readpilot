import type { CallRpc } from '../../lib/types.ts'

/**
 * DSH reuses a blank workspace session for "New session". Drop provisional
 * book conversations first so the DSH action cannot pick one.
 */
export function guardDshNewSession(runtime: any, call: CallRpc): () => void {
  const workspace = runtime?.uiWorkspace
  const originalStart = workspace?.startSession
  const originalOpen = workspace?.openWorkspace
  if (typeof originalStart !== 'function' || typeof originalOpen !== 'function') return () => {}

  let guarded = false
  const wrappedOpen = async function (this: any, workspaceId: any, beforeOpen?: any, options?: any) {
    if (!guarded) return originalOpen.call(this, workspaceId, beforeOpen, options)
    guarded = false
    try {
      await call('cleanupBlankSessions', {})
    } catch {
      // Older or unavailable hosts keep DSH's normal new-session behavior.
    }
    return originalOpen.call(this, workspaceId, beforeOpen, options)
  }
  const wrappedStart = function (this: any, workspaceId?: any, options?: any) {
    guarded = true
    try {
      originalStart.call(this, workspaceId, options)
    } finally {
      // DSH calls openWorkspace synchronously; clear the marker if it chooses no target.
      guarded = false
    }
  }
  try {
    workspace.openWorkspace = wrappedOpen
    workspace.startSession = wrappedStart
  } catch {
    workspace.openWorkspace = originalOpen
    workspace.startSession = originalStart
    return () => {}
  }
  return () => {
    if (workspace.openWorkspace === wrappedOpen) workspace.openWorkspace = originalOpen
    if (workspace.startSession === wrappedStart) workspace.startSession = originalStart
  }
}
