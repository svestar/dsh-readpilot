export const PRIVACY_ENDPOINTS = {
  privacyState: 'privacyState',
  privacyConsent: 'privacyConsent',
  privacySetSemantic: 'privacySetSemantic',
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
  model: string
  enabled: boolean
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
}

export interface PrivacyConsentInput {
  capability: PrivacyCapabilityId
  granted: boolean
}

export interface PrivacySetSemanticInput {
  enabled: boolean
}

export type PrivacyClearTarget = 'translation' | 'semantic' | 'all'

export interface PrivacyClearInput {
  target: PrivacyClearTarget
}

export interface PrivacyClearResult {
  translationEntries: number
  semanticBooks: number
}