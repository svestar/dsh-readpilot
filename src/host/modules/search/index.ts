import type { HostModule } from '../../types.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { Book } from '../library/book.ts'
import type { BookCacheRecord } from '../reading/cache-store.ts'
import { createSearchHandlers } from './handlers.ts'
import type { SearchProvider } from './provider.ts'
import type { LocalSearchSources } from './local-sources.ts'
import { createSearch } from './service.ts'

export interface SearchModuleOptions {
  resolveBook(bookId: unknown): Promise<Book>
  libraryBooks(): Promise<Book[]>
  ensureParsed(book: Book): Promise<BookCacheRecord>
  workspaceLanguage?(): WorkspaceLanguage
  provider?: SearchProvider
  local?: LocalSearchSources
}

export function createSearchModule(options: SearchModuleOptions): { module: HostModule; search: ReturnType<typeof createSearch> } {
  const search = createSearch(options)
  return {
    search,
    module: {
      id: 'search',
      handlers: createSearchHandlers(search),
      tools: [],
    },
  }
}
