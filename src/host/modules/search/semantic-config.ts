import { createHash } from 'node:crypto'
import type { EmbeddingConfig } from './embeddings.ts'

export interface StoredSemanticConfig {
  endpoint?: string
  model?: string
  apiKeyEnv?: string
}

/** UI-saved values override the plugin config; absent keys keep the config default. */
export function resolveSemanticConfig(base: EmbeddingConfig, stored: StoredSemanticConfig | null): EmbeddingConfig {
  return {
    endpoint: stored?.endpoint ?? base.endpoint,
    model: stored?.model ?? base.model,
    apiKeyEnv: stored?.apiKeyEnv ?? base.apiKeyEnv,
  }
}

/** Cache key for one effective provider configuration. */
export function semanticConfigKey(config: EmbeddingConfig): string {
  return `${config.endpoint}\u0000${config.model}\u0000${config.apiKeyEnv ?? ''}`
}

/** Opaque stable fingerprint persisted with an index so a provider change rebuilds it. */
export function semanticConfigFingerprint(configKey: string): string {
  return createHash('sha256').update(`semantic-config\u0000${configKey}`).digest('hex')
}

/** Full endpoint without credentials, query or hash, for the settings form. */
export function sanitizedEndpoint(endpoint: string): string {
  try {
    const url = new URL(endpoint)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    url.username = ''
    url.password = ''
    url.search = ''
    url.hash = ''
    return url.toString()
  } catch {
    return ''
  }
}