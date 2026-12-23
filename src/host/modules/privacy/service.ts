import type {
  PrivacyCacheStats,
  PrivacyCapability,
  PrivacyClearInput,
  PrivacyClearResult,
  PrivacyConsentInput,
  PrivacySetSemanticConfigInput,
  PrivacySetSemanticInput,
  PrivacyState,
} from '../../../shared/contracts/privacy.ts'
import type { TranslationProviderList } from '../../../shared/contracts/translation.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { EmbeddingConfig } from '../search/embeddings.ts'
import { embeddingEndpointOrigin, isLocalEndpoint } from '../search/embeddings.ts'
import { clearSemanticIndexes, semanticIndexStats } from '../search/index-store.ts'
import type { createSemanticIndexBuilder } from '../search/index-build.ts'
import { resolveSemanticConfig, sanitizedEndpoint, semanticConfigKey } from '../search/semantic-config.ts'
import type { createSemanticSearchSettings } from '../search/settings.ts'
import { ReaderError } from '../../lib/errors.ts'

export interface TranslationPrivacyPort {
  translationProviders(): Promise<TranslationProviderList>
  translationCacheClear(): Promise<{ cleared: true }>
  translationCacheStats(): Promise<{ entries: number }>
}

export interface PrivacyDependencies {
  dataDir: string
  semanticBaseConfig: EmbeddingConfig
  semanticSettings: ReturnType<typeof createSemanticSearchSettings>
  builder: ReturnType<typeof createSemanticIndexBuilder>
  translation: TranslationPrivacyPort
  /** Current library books; indexes for removed books are not reported. */
  books(): Promise<Array<{ id: string; supported: boolean }>>
  workspaceLanguage?(): WorkspaceLanguage
}

function localized(language: WorkspaceLanguage, zh: string, en: string): string {
  return language === 'en' ? en : zh
}

export function createPrivacyService(deps: PrivacyDependencies) {
  const language = () => deps.workspaceLanguage?.() ?? 'zh'

  async function effectiveConfig(): Promise<EmbeddingConfig> {
    const settings = await deps.semanticSettings.read()
    return resolveSemanticConfig(deps.semanticBaseConfig, settings.config)
  }

  const configured = (config: EmbeddingConfig): boolean => Boolean(config.endpoint.trim())
    && Boolean(embeddingEndpointOrigin(config.endpoint))
    && Boolean(config.model.trim())

  async function capabilities(config: EmbeddingConfig, configuredNow: boolean, consentedAt: string | null): Promise<PrivacyCapability[]> {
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
        available: configuredNow,
        provider: configuredNow ? config.model : '',
        scope: 'requested-chapter-text',
        local: configuredNow ? isLocalEndpoint(config.endpoint) : false,
        consentedAt,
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
    // 状态快照跨多个 await；构建期间读取的缓存可能只写入了一部分，必须让调用方知道仍在构建。
    const statusBefore = deps.builder.status()
    const settings = await deps.semanticSettings.read()
    const config = resolveSemanticConfig(deps.semanticBaseConfig, settings.config)
    const configuredNow = configured(config)
    const consentValid = Boolean(settings.consentedAt) && settings.consentedConfigKey === semanticConfigKey(config)
    const books = await deps.books()
    const cachesNow = await caches()
    const indexBuild = deps.builder.status()
    return {
      capabilities: await capabilities(config, configuredNow, consentValid ? settings.consentedAt : null),
      semantic: {
        configured: configuredNow,
        endpoint: configuredNow ? embeddingEndpointOrigin(config.endpoint) : '',
        endpointUrl: configuredNow ? sanitizedEndpoint(config.endpoint) : '',
        model: config.model,
        apiKeyEnv: config.apiKeyEnv ?? '',
        enabled: configuredNow && settings.enabled && consentValid,
        totalBooks: books.filter(book => book.supported).length,
      },
      caches: cachesNow,
      indexBuild: statusBefore.running ? statusBefore : indexBuild,
    }
  }

  async function privacyConsent(input: PrivacyConsentInput): Promise<PrivacyState> {
    if (input?.capability !== 'semantic-search') {
      throw new ReaderError(
        'privacy-consent-unsupported',
        localized(language(), '该能力不需要宿主同意记录', 'This capability has no host consent record'),
      )
    }
    const config = await effectiveConfig()
    if (input.granted === true) {
      if (!configured(config)) {
        throw new ReaderError(
          'semantic-search-unconfigured',
          localized(language(), '语义检索尚未配置 Provider', 'Semantic search has no configured provider'),
        )
      }
      await deps.semanticSettings.write({
        consentedAt: new Date().toISOString(),
        consentedConfigKey: semanticConfigKey(config),
      })
    } else {
      await deps.builder.stop()
      await deps.semanticSettings.write({ enabled: false, consentedAt: null, consentedConfigKey: null })
    }
    return await privacyState()
  }

  async function privacySetSemantic(input: PrivacySetSemanticInput): Promise<PrivacyState> {
    if (input?.enabled === true) {
      const config = await effectiveConfig()
      if (!configured(config)) {
        throw new ReaderError(
          'semantic-search-unconfigured',
          localized(language(), '语义检索尚未配置 Provider', 'Semantic search has no configured provider'),
        )
      }
      const settings = await deps.semanticSettings.read()
      if (!settings.consentedAt || settings.consentedConfigKey !== semanticConfigKey(config)) {
        throw new ReaderError(
          'privacy-consent-required',
          localized(language(), '启用语义检索前需要先同意文本外发', 'Consent is required before enabling semantic search'),
        )
      }
      await deps.semanticSettings.write({ enabled: true })
    } else {
      await deps.builder.stop()
      await deps.semanticSettings.write({ enabled: false })
    }
    return await privacyState()
  }

  async function privacySetSemanticConfig(input: PrivacySetSemanticConfigInput): Promise<PrivacyState> {
    const endpoint = typeof input?.endpoint === 'string' ? input.endpoint.trim() : ''
    const model = typeof input?.model === 'string' ? input.model.trim() : ''
    const apiKeyEnv = typeof input?.apiKeyEnv === 'string' ? input.apiKeyEnv.trim() : ''
    if (endpoint && !embeddingEndpointOrigin(endpoint)) {
      throw new ReaderError(
        'semantic-search-invalid-endpoint',
        localized(language(), '语义检索地址必须是 http(s) URL', 'Semantic search endpoint must be an http(s) URL'),
      )
    }
    if (endpoint && !model) {
      throw new ReaderError(
        'semantic-search-unconfigured',
        localized(language(), '配置地址时需要填写模型名', 'A model name is required with an endpoint'),
      )
    }
    const current = await effectiveConfig()
    const next: EmbeddingConfig = { endpoint, model, apiKeyEnv }
    if (semanticConfigKey(current) === semanticConfigKey(next)) return await privacyState()
    await deps.builder.stop()
    await deps.semanticSettings.write({
      config: { endpoint, model, apiKeyEnv },
      enabled: false,
      consentedAt: null,
      consentedConfigKey: null,
    })
    return await privacyState()
  }

  async function semanticBuildIndex(): Promise<PrivacyState> {
    await deps.builder.start()
    return await privacyState()
  }

  async function semanticCancelBuild(): Promise<PrivacyState> {
    deps.builder.cancel()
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
      await deps.builder.stop()
      semanticBooks = before.semanticBooks
      await clearSemanticIndexes(deps.dataDir)
    }
    return { translationEntries, semanticBooks }
  }

  return {
    privacyState,
    privacyConsent,
    privacySetSemantic,
    privacySetSemanticConfig,
    semanticBuildIndex,
    semanticCancelBuild,
    privacyClear,
  }
}
