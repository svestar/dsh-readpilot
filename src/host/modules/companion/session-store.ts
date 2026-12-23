import type { SessionMap } from '../../../shared/contracts/companion.ts'
import { pathsFor } from '../../lib/data-paths.ts'
import { readJsonStrict, writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'

export async function loadSessions(dataDir: string): Promise<SessionMap> {
  return readJsonStrict<SessionMap>(pathsFor(dataDir).sessions, {})
}

/** 与会话写入共用队列读取，等待已排队的提交落盘后再返回权威映射。 */
export function loadSessionsQueued(dataDir: string): Promise<SessionMap> {
  return enqueueWrite(`sessions:${dataDir}`, () => loadSessions(dataDir))
}

export async function saveSessions(dataDir: string, sessions: SessionMap): Promise<void> {
  await writeJson(pathsFor(dataDir).sessions, sessions)
}
