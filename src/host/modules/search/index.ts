import type { HostModule } from '../../types.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { Book } from '../library/book.ts'
import type { BookCacheRecord } from '../reading/cache-store.ts'
import { createSearchHandlers } from './handlers.ts'
import type { SearchProvider } from './provider.ts'
import type { LocalSearchSources } from './local-sources.ts'
import { createSearch } from './service.ts'
import { createEmbeddingClient, embeddingEndpointOrigin, type EmbeddingClient, type EmbeddingConfig } from './embeddings.ts'
import { createLiteralSearchProvider } from './provider.ts'
import { createSemanticSearchProvider } from './semantic.ts'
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
  semanticConfig: EmbeddingConfig
  semanticSettings: ReturnType<typeof createSemanticSearchSettings>
} {
  const semanticConfig = options.semantic ?? DEFAULT_SEMANTIC
  const semanticSettings = createSemanticSearchSettings(options.dataDir)
  const literal = createLiteralSearchProvider(options.ensureParsed)
  let client: EmbeddingClient | null = null
  const semantic = createSemanticSearchProvider({
    dataDir: options.dataDir,
    client: () => client ??= createEmbeddingClient(semanticConfig),
    ensureParsed: options.ensureParsed,
  })
  const providerFor = async (): Promise<SearchProvider> => {
    const state = await semanticSettings.read()
    const configured = Boolean(semanticConfig.endpoint.trim())
      && Boolean(embeddingEndpointOrigin(semanticConfig.endpoint))
    return configured && state.enabled && state.consentedAt ? semantic : literal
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
    semanticConfig,
    semanticSettings,
    module: {
      id: 'search',
      handlers: createSearchHandlers(search),
      tools: [],
    },
  }
}