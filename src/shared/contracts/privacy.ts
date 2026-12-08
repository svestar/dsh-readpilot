export const PRIVACY_ENDPOINTS = {
  privacyState: 'privacyState',
  privacyConsent: 'privacyConsent',
  privacySetSemantic: 'privacySetSemantic',
  privacySetSemanticConfig: 'privacySetSemanticConfig',
  semanticBuildIndex: 'semanticBuildIndex',
  semanticCancelBuild: 'semanticCancelBuild',
  privacyClear: 'privacyClear',
} as const

export type PrivacyCapabilityId = 'translation' | 'semantic-search' | 'ocr'

/** Stable scope keys; the client localizes them. */
export type PrivacyScope = 'selected-or-visible-text' | 'requested-chapter-text' | 'page-images'

export interface PrivacyCapability {
  id: PrivacyCapabilityId
  available: boolean
  /** Provider display data, never a secret. */
  provider: string
  scope: PrivacyScope
  /** True when the provider endpoint runs on this machine. */
  local: boolean
  /** Consent time; null when the capability has no host-recorded consent. */
  consentedAt: string | null
}

export interface SemanticSearchState {
  configured: boolean
  /** Provider origin only, so a URL with credentials is never echoed. */
  endpoint: string
  /** Sanitized full endpoint for the settings form (no credentials, query or hash). */
  endpointUrl: string
  model: string
  /** Environment variable name holding the bearer token; never the token itself. */
  apiKeyEnv: string
  enabled: boolean
  /** Supported books in the current library. */
  totalBooks: number
}

export interface SemanticIndexBuildStatus {
  running: boolean
  total: number
  done: number
  indexed: number
  skipped: number
  failed: number
  error: string | null
  startedAt: string | null
  finishedAt: string | null
}

export interface PrivacyCacheStats {
  translationEntries: number
  semanticBooks: number
  semanticBytes: number
}

export interface PrivacyState {
  capabilities: PrivacyCapability[]
  semantic: SemanticSearchState
  caches: PrivacyCacheStats
  indexBuild: SemanticIndexBuildStatus
}

export interface PrivacyConsentInput {
  capability: PrivacyCapabilityId
  granted: boolean
}

export interface PrivacySetSemanticInput {
  enabled: boolean
}

export interface PrivacySetSemanticConfigInput {
  endpoint: string
  model: string
  apiKeyEnv: string
}

export type PrivacyClearTarget = 'translation' | 'semantic' | 'all'

export interface PrivacyClearInput {
  target: PrivacyClearTarget
}

export interface PrivacyClearResult {
  translationEntries: number
  semanticBooks: number
}