import type { HostModule } from '../../types.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { SearchMode } from '../../../shared/contracts/search.ts'
import type { Book } from '../library/book.ts'
import type { BookCacheRecord } from '../reading/cache-store.ts'
import { createSearchHandlers } from './handlers.ts'
import type { SearchProvider } from './provider.ts'
import type { LocalSearchSources } from './local-sources.ts'
import { createSearch } from './service.ts'
import {
  EmbeddingError,
  createEmbeddingClient,
  embeddingEndpointOrigin,
  type EmbeddingClient,
  type EmbeddingConfig,
} from './embeddings.ts'
import { SearchProviderError, createLiteralSearchProvider } from './provider.ts'
import { createSemanticSearchProvider } from './semantic.ts'
import { createHybridSearchProvider } from './hybrid.ts'
import { createSemanticIndexBuilder } from './index-build.ts'
import { resolveSemanticConfig, semanticConfigKey } from './semantic-config.ts'
import { createSemanticSearchSettings } from './settings.ts'

const DEFAULT_SEMANTIC: EmbeddingConfig = {
  endpoint: '',
  model: 'text-embedding-3-small',
  apiKeyEnv: 'DSH_READPILOT_EMBEDDING_KEY',
}

export interface SearchModuleOptions {
  dataDir: string
  resolveBook(bookId: unknown): Promise<Book>
  libraryBooks(): Promise<Book[]>
  ensureParsed(book: Book): Promise<BookCacheRecord>
  workspaceLanguage?(): WorkspaceLanguage
  semantic?: EmbeddingConfig
  local?: LocalSearchSources
}

export function createSearchModule(options: SearchModuleOptions): {
  module: HostModule
  search: ReturnType<typeof createSearch>
  semanticBaseConfig: EmbeddingConfig
  semanticSettings: ReturnType<typeof createSemanticSearchSettings>
  semanticConfigFor(): Promise<EmbeddingConfig>
  semanticClient(): Promise<EmbeddingClient>
  semanticBuilder: ReturnType<typeof createSemanticIndexBuilder>
} {
  const semanticBaseConfig = options.semantic ?? DEFAULT_SEMANTIC
  const semanticSettings = createSemanticSearchSettings(options.dataDir)
  const literal = createLiteralSearchProvider(options.ensureParsed)
  let client: EmbeddingClient | null = null
  let clientKey = ''
  const semanticConfigFor = async (): Promise<EmbeddingConfig> => {
    const settings = await semanticSettings.read()
    return resolveSemanticConfig(semanticBaseConfig, settings.config)
  }
  const semanticClient = async (): Promise<EmbeddingClient> => {
    const config = await semanticConfigFor()
    const key = semanticConfigKey(config)
    if (!client || key !== clientKey) {
      client = createEmbeddingClient(config)
      clientKey = key
    }
    const raw = client
    return {
      model: raw.model,
      async embed(texts) {
        const settings = await semanticSettings.read()
        if (!settings.enabled || !settings.consentedAt || settings.consentedConfigKey !== key) {
          throw new EmbeddingError('semantic search was disabled or its consent was revoked', false)
        }
        return await raw.embed(texts)
      },
    }
  }
  const semantic = createSemanticSearchProvider({
    dataDir: options.dataDir,
    client: semanticClient,
    ensureParsed: options.ensureParsed,
    books: options.libraryBooks,
  })
  const hybrid = createHybridSearchProvider(literal, semantic)
  const semanticBuilder = createSemanticIndexBuilder({
    dataDir: options.dataDir,
    books: options.libraryBooks,
    ensureParsed: options.ensureParsed,
    client: semanticClient,
    settings: semanticSettings,
  })
  const providerFor = async (mode: SearchMode): Promise<SearchProvider> => {
    if (mode === 'literal') return literal
    const settings = await semanticSettings.read().catch((error: unknown): never => {
      const reason = error instanceof Error ? error.message : String(error)
      throw new SearchProviderError(`semantic settings read failed: ${reason}`, true)
    })
    const config = resolveSemanticConfig(semanticBaseConfig, settings.config)
    const configured = Boolean(config.endpoint.trim())
      && Boolean(embeddingEndpointOrigin(config.endpoint))
      && Boolean(config.model.trim())
    const consented = Boolean(settings.consentedAt) && settings.consentedConfigKey === semanticConfigKey(config)
    if (!configured || !settings.enabled || !consented) return literal
    return mode === 'hybrid' ? hybrid : semantic
  }
  const search = createSearch({
    resolveBook: options.resolveBook,
    libraryBooks: options.libraryBooks,
    ensureParsed: options.ensureParsed,
    workspaceLanguage: options.workspaceLanguage,
    provider: literal,
    providerFor,
    local: options.local,
  })
  return {
    search,
    semanticBaseConfig,
    semanticSettings,
    semanticConfigFor,
    semanticClient,
    semanticBuilder,
    module: {
      id: 'search',
      handlers: createSearchHandlers(search),
      tools: [],
    },
  }
}
