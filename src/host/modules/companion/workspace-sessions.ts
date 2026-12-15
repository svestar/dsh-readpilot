import type { HostContext } from '../../types.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import { loadSessions, saveSessions } from './session-store.ts'

export interface BlankSessionCleanupOptions {
  dataDir: string
  ctx?: HostContext
}

/** Archives book conversations that never received a message and drops their bindings. */
export function createBlankSessionCleanup(options: BlankSessionCleanupOptions) {
  async function blankState(sessionId: string): Promise<boolean | null> {
    const query = options.ctx?.get('sessionQuery') as any
    if (!query || typeof query.readSession !== 'function') return null
    let snapshot: any
    try {
      snapshot = await query.readSession(sessionId)
    } catch {
      return null
    }
    return !(Array.isArray(snapshot?.events) && snapshot.events.some((event: any) => event?.type === 'turn/start'))
  }

  async function cleanupBlankSessions(): Promise<{ count: number; sessionIds: string[] }> {
    const sessions = await loadSessions(options.dataDir)
    const ids = [...new Set(
      Object.values(sessions)
        .map(entry => entry.sessionId)
        .filter((sessionId): sessionId is string => Boolean(sessionId)),
    )]
    if (ids.length === 0) return { count: 0, sessionIds: [] }
    const registry = options.ctx?.get('workspaceRegistry') as any
    if (!registry || typeof registry.archiveSession !== 'function') return { count: 0, sessionIds: [] }
    const cleaned: string[] = []
    for (const sessionId of ids) {
      if (await blankState(sessionId) !== true) continue
      try {
        await registry.archiveSession(sessionId)
      } catch {
        continue
      }
      cleaned.push(sessionId)
    }
    if (cleaned.length > 0) {
      const removing = new Set(cleaned)
      await enqueueWrite(`sessions:${options.dataDir}`, async () => {
        const current = await loadSessions(options.dataDir)
        let changed = false
        for (const [bookId, entry] of Object.entries(current)) {
          if (!removing.has(entry.sessionId)) continue
          delete current[bookId]
          changed = true
        }
        if (changed) await saveSessions(options.dataDir, current)
      })
    }
    return { count: cleaned.length, sessionIds: cleaned }
  }

  return { cleanupBlankSessions }
}
