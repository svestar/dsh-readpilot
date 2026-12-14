import { join } from 'node:path'
import { readJson, writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import type { StoredSemanticConfig } from './semantic-config.ts'

const FILE_NAME = 'semantic-search.json'

export interface SemanticSearchSettings {
  enabled: boolean
  /** Host-recorded consent; enabling requires it. */
  consentedAt: string | null
  /** Configuration the consent was granted for; a different provider needs fresh consent. */
  consentedConfigKey: string | null
  /** Values saved from the privacy panel; absent keys fall back to plugin config. */
  config: StoredSemanticConfig | null
}

const DEFAULTS: SemanticSearchSettings = {
  enabled: false,
  consentedAt: null,
  consentedConfigKey: null,
  config: null,
}

interface SettingsFile {
  version: 1 | 2
  enabled?: boolean
  consentedAt?: string | null
  consentedConfigKey?: string | null
  config?: StoredSemanticConfig | null
}

function storedConfig(value: unknown): StoredSemanticConfig | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const config: StoredSemanticConfig = {}
  if (typeof record.endpoint === 'string') config.endpoint = record.endpoint
  if (typeof record.model === 'string') config.model = record.model
  if (typeof record.apiKeyEnv === 'string') config.apiKeyEnv = record.apiKeyEnv
  return Object.keys(config).length > 0 ? config : null
}

/** Persistent opt-in state, consent and UI overrides for semantic search. */
export function createSemanticSearchSettings(dataDir: string) {
  const path = join(dataDir, FILE_NAME)
  const key = `semantic-search:${dataDir}`
  let cached: SemanticSearchSettings | null = null
  let writeTail: Promise<void> = Promise.resolve()

  async function read(): Promise<SemanticSearchSettings> {
    if (cached) return cached
    const value = await readJson<SettingsFile | null>(path, null)
    cached = value && (value.version === 1 || value.version === 2)
      ? {
        enabled: value.enabled === true,
        consentedAt: typeof value.consentedAt === 'string' && value.consentedAt ? value.consentedAt : null,
        consentedConfigKey: typeof value.consentedConfigKey === 'string' && value.consentedConfigKey
          ? value.consentedConfigKey
          : null,
        config: storedConfig(value.config),
      }
      : { ...DEFAULTS }
    return cached
  }

  async function write(patch: Partial<SemanticSearchSettings>): Promise<SemanticSearchSettings> {
    const task = writeTail.then(async () => {
      const current = await read()
      const next: SemanticSearchSettings = {
        enabled: patch.enabled ?? current.enabled,
        consentedAt: patch.consentedAt === undefined ? current.consentedAt : patch.consentedAt,
        consentedConfigKey: patch.consentedConfigKey === undefined
          ? current.consentedConfigKey
          : patch.consentedConfigKey,
        config: patch.config === undefined ? current.config : patch.config,
      }
      await enqueueWrite(key, () => writeJson(path, { version: 2, ...next } satisfies SettingsFile))
      cached = next
      return next
    })
    writeTail = task.then(() => undefined, () => undefined)
    return task
  }

  return { read, write }
}
