import { join } from 'node:path'
import { readJson, writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'

const FILE_NAME = 'semantic-search.json'

export interface SemanticSearchSettings {
  enabled: boolean
  /** Host-recorded consent; enabling requires it. */
  consentedAt: string | null
}

const DEFAULTS: SemanticSearchSettings = { enabled: false, consentedAt: null }

interface SettingsFile extends SemanticSearchSettings {
  version: 1
}

/** Persistent opt-in state and consent for the semantic search provider. */
export function createSemanticSearchSettings(dataDir: string) {
  const path = join(dataDir, FILE_NAME)
  const key = `semantic-search:${dataDir}`
  let cached: SemanticSearchSettings | null = null

  async function read(): Promise<SemanticSearchSettings> {
    if (cached) return cached
    const value = await readJson<Partial<SettingsFile> | null>(path, null)
    cached = value && value.version === 1
      ? {
        enabled: value.enabled === true,
        consentedAt: typeof value.consentedAt === 'string' && value.consentedAt ? value.consentedAt : null,
      }
      : { ...DEFAULTS }
    return cached
  }

  async function write(patch: Partial<SemanticSearchSettings>): Promise<SemanticSearchSettings> {
    const current = await read()
    const next: SemanticSearchSettings = {
      enabled: patch.enabled ?? current.enabled,
      consentedAt: patch.consentedAt === undefined ? current.consentedAt : patch.consentedAt,
    }
    cached = next
    await enqueueWrite(key, () => writeJson(path, { version: 1, ...next } satisfies SettingsFile))
    return next
  }

  return { read, write }
}