import type {
  PrivacyCacheStats,
  PrivacyCapability,
  PrivacyClearInput,
  PrivacyClearResult,
  PrivacyConsentInput,
  PrivacySetSemanticInput,
  PrivacyState,
} from '../../../shared/contracts/privacy.ts'
import type { TranslationProviderList } from '../../../shared/contracts/translation.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { EmbeddingConfig } from '../search/embeddings.ts'
import { embeddingEndpointOrigin, isLocalEndpoint } from '../search/embeddings.ts'
import { clearSemanticIndexes, semanticIndexStats } from '../search/index-store.ts'
import type { createSemanticSearchSettings } from '../search/settings.ts'
import { ReaderError } from '../../lib/errors.ts'

export interface TranslationPrivacyPort {
  translationProviders(): Promise<TranslationProviderList>
  translationCacheClear(): Promise<{ cleared: true }>
  translationCacheStats(): Promise<{ entries: number }>
}

export interface PrivacyDependencies {
  dataDir: string
  semanticConfig: EmbeddingConfig
  semanticSettings: ReturnType<typeof createSemanticSearchSettings>
  translation: TranslationPrivacyPort
  /** Current library books; indexes for removed books are not reported. */
  books(): Promise<Array<{ id: string }>>
  workspaceLanguage?(): WorkspaceLanguage
}

function localized(language: WorkspaceLanguage, zh: string, en: string): string {
  return language === 'en' ? en : zh
}

export function createPrivacyService(deps: PrivacyDependencies) {
  const language = () => deps.workspaceLanguage?.() ?? 'zh'
  const semanticConfigured = () => Boolean(deps.semanticConfig.endpoint.trim())
    && Boolean(embeddingEndpointOrigin(deps.semanticConfig.endpoint))

  async function capabilities(): Promise<PrivacyCapability[]> {
    const settings = await deps.semanticSettings.read()
    const configured = semanticConfigured()
    let translationProvider = 'Bing / Google'
    try {
      const list = await deps.translation.translationProviders()
      const names = list.providers.map(provider => provider.name).filter(Boolean)
      if (names.length > 0) translationProvider = names.join(' / ')
    } catch {
      // Keep the fallback provider label when the host translator is unavailable.
    }
    return [
      {
        id: 'translation',
        available: true,
        provider: translationProvider,
        scope: 'selected-or-visible-text',
        local: false,
        consentedAt: null,
      },
      {
        id: 'semantic-search',
        available: configured,
        provider: configured ? deps.semanticConfig.model : '',
        scope: 'requested-chapter-text',
        local: configured ? isLocalEndpoint(deps.semanticConfig.endpoint) : false,
        consentedAt: settings.consentedAt,
      },
      {
        id: 'ocr',
        available: false,
        provider: '',
        scope: 'page-images',
        local: false,
        consentedAt: null,
      },
    ]
  }

  async function caches(): Promise<PrivacyCacheStats> {
    const [translation, books] = await Promise.all([
      deps.translation.translationCacheStats(),
      deps.books(),
    ])
    const semantic = await semanticIndexStats(deps.dataDir, new Set(books.map(book => book.id)))
    return {
      translationEntries: translation.entries,
      semanticBooks: semantic.books,
      semanticBytes: semantic.bytes,
    }
  }

  async function privacyState(): Promise<PrivacyState> {
    const settings = await deps.semanticSettings.read()
    const configured = semanticConfigured()
    return {
      capabilities: await capabilities(),
      semantic: {
        configured,
        endpoint: configured ? embeddingEndpointOrigin(deps.semanticConfig.endpoint) : '',
        model: deps.semanticConfig.model,
        enabled: configured && settings.enabled && settings.consentedAt !== null,
      },
      caches: await caches(),
    }
  }

  async function privacyConsent(input: PrivacyConsentInput): Promise<PrivacyState> {
    if (input?.capability !== 'semantic-search') {
      throw new ReaderError(
        'privacy-consent-unsupported',
        localized(language(), '该能力不需要宿主同意记录', 'This capability has no host consent record'),
      )
    }
    if (input.granted === true) {
      if (!semanticConfigured()) {
        throw new ReaderError(
          'semantic-search-unconfigured',
          localized(language(), '语义检索尚未配置 Provider', 'Semantic search has no configured provider'),
        )
      }
      await deps.semanticSettings.write({ consentedAt: new Date().toISOString() })
    } else {
      await deps.semanticSettings.write({ enabled: false, consentedAt: null })
    }
    return await privacyState()
  }

  async function privacySetSemantic(input: PrivacySetSemanticInput): Promise<PrivacyState> {
    if (input?.enabled === true) {
      if (!semanticConfigured()) {
        throw new ReaderError(
          'semantic-search-unconfigured',
          localized(language(), '语义检索尚未配置 Provider', 'Semantic search has no configured provider'),
        )
      }
      const settings = await deps.semanticSettings.read()
      if (!settings.consentedAt) {
        throw new ReaderError(
          'privacy-consent-required',
          localized(language(), '启用语义检索前需要先同意文本外发', 'Consent is required before enabling semantic search'),
        )
      }
      await deps.semanticSettings.write({ enabled: true })
    } else {
      await deps.semanticSettings.write({ enabled: false })
    }
    return await privacyState()
  }

  async function privacyClear(input: PrivacyClearInput): Promise<PrivacyClearResult> {
    const target = input?.target
    if (target !== 'translation' && target !== 'semantic' && target !== 'all') {
      throw new ReaderError(
        'privacy-invalid-target',
        localized(language(), '清理目标无效', 'Invalid cache clear target'),
      )
    }
    const before = await caches()
    let translationEntries = 0
    let semanticBooks = 0
    if (target === 'translation' || target === 'all') {
      await deps.translation.translationCacheClear()
      translationEntries = before.translationEntries
    }
    if (target === 'semantic' || target === 'all') {
      semanticBooks = before.semanticBooks
      await clearSemanticIndexes(deps.dataDir)
    }
    return { translationEntries, semanticBooks }
  }

  return { privacyState, privacyConsent, privacySetSemantic, privacyClear }
}