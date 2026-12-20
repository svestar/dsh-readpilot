import type { SessionMap } from '../../../shared/contracts/companion.ts'
import { pathsFor } from '../../lib/data-paths.ts'
import { readJsonStrict, writeJson } from '../../lib/fs-json.ts'

export async function loadSessions(dataDir: string): Promise<SessionMap> {
  return readJsonStrict<SessionMap>(pathsFor(dataDir).sessions, {})
}

export async function saveSessions(dataDir: string, sessions: SessionMap): Promise<void> {
  await writeJson(pathsFor(dataDir).sessions, sessions)
}
