import test from 'node:test'
import assert from 'node:assert/strict'
import type { Book } from '../src/host/modules/library/book.ts'
import { createSearch } from '../src/host/modules/search/service.ts'
import { createLiteralSearchProvider, SearchProviderError } from '../src/host/modules/search/provider.ts'
import type { SearchProvider } from '../src/host/modules/search/provider.ts'
import { createHybridSearchProvider } from '../src/host/modules/search/hybrid.ts'
import { createSemanticSearchProvider } from '../src/host/modules/search/semantic.ts'

const book: Book = {
  id: 'book-1',
  title: 'demo',
  path: 'demo.txt',
  format: 'txt',
  supported: true,
  size: 10,
  mtimeMs: 0,
  contentKey: 'key',
}
const chapters = [{ id: 'c001', title: '第一章', blocks: [{ type: 'p', text: '猫在窗台' }], chars: 4 }]
const ensureParsed = async () => ({ chapters }) as any

function baseSearch(provider: SearchProvider) {
  return createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed,
    provider,
  })
}

test('direct_builtin_hybrid_fallback_relabels_literal', async () => {
  const semantic = createSemanticSearchProvider({
    dataDir: 'unused',
    client: async () => ({ model: 'mock', async embed() { throw new SearchProviderError('upstream timeout', true) } }),
    ensureParsed,
    books: async () => [book],
  })
  const hybrid = createHybridSearchProvider(createLiteralSearchProvider(ensureParsed), semantic)
  const result = await baseSearch(hybrid)({ bookId: book.id, query: '猫在', scope: 'book', mode: 'hybrid' })
  assert.deepEqual(
    [result.provider, result.mode, result.fallback?.from, result.fallback?.cause, result.truncated],
    ['literal', 'literal', 'hybrid', 'partial', true],
  )
  assert.ok(result.matches.length > 0)
})

test('direct_builtin_semantic_error_falls_back_without_recursion', async () => {
  const semantic = createSemanticSearchProvider({
    dataDir: 'unused',
    client: async () => ({ model: 'mock', async embed() { throw new SearchProviderError('upstream 503', true) } }),
    ensureParsed,
    books: async () => [book],
  })
  const result = await baseSearch(semantic)({ bookId: book.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.deepEqual(
    [result.provider, result.mode, result.fallback?.from, result.fallback?.reason, result.fallback?.cause, result.truncated],
    ['literal', 'literal', 'semantic', 'upstream 503', 'unavailable', true],
  )
  assert.ok(result.matches.length > 0)
})

test('custom_semantic_names_without_degrades_flag_do_not_fall_back', async () => {
  for (const name of ['semantic', 'hybrid'] as const) {
    const custom: SearchProvider = {
      name,
      async search() { throw new SearchProviderError('upstream timeout', true) },
    }
    const search = createSearch({
      resolveBook: async () => book,
      libraryBooks: async () => [book],
      ensureParsed: async () => { throw new Error('literal provider should not run') },
      providerFor: async () => custom,
    })
    await assert.rejects(
      () => search({ bookId: book.id, query: '猫在', scope: 'book', mode: name }),
      (error: any) => error.code === 'search-provider-unavailable' && error.retryable === true,
    )
  }
})

test('text_search_keeps_custom_provider_hit_kind_text', async () => {
  const custom: SearchProvider = {
    name: 'custom',
    async search() {
      const quote = '猫在'
      const jumpUrl = 'https://dsh-readpilot.invalid/jump?book=book-1&chapter=c001&offset=0'
      return {
        matches: [{
          bookId: book.id, chapterId: 'c001', offset: 0, bookTitle: book.title, chapterTitle: '第一章',
          snippet: quote, locator: `${book.id}:c001:0`, jumpUrl, kind: 'annotation',
          source: {
            bookTitle: book.title, chapterTitle: '第一章', quote, locator: `${book.id}:c001:0`, jumpUrl,
            location: { bookId: book.id, chapterId: 'c001', offset: 0 },
          },
        }] as any,
        limited: false, unreadable: false, unreadableBooks: [], scanned: 1,
      }
    },
  }
  const search = createSearch({
    resolveBook: async () => book, libraryBooks: async () => [book], ensureParsed, provider: custom,
  })
  const result = await search({ bookId: book.id, query: '猫在', scope: 'book', mode: 'literal' })
  assert.equal(result.matches.length, 1)
  assert.equal(result.matches[0].kind, 'text')
})

test('custom_degrades_to_literal_provider_falls_back_on_retryable_error', async () => {
  const custom: SearchProvider = {
    name: 'composite',
    degradesToLiteral: true,
    async search() { throw new SearchProviderError('upstream busy', true) },
  }
  const search = createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed,
    providerFor: async () => custom,
  })
  const result = await search({ bookId: book.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.deepEqual(
    [result.provider, result.mode, result.fallback?.from, result.fallback?.reason, result.fallback?.cause, result.truncated],
    ['literal', 'literal', 'composite', 'upstream busy', 'unavailable', true],
  )
  assert.ok(result.matches.length > 0)
})

test('provider_for_degrades_to_literal_fallback_relabels_literal', async () => {
  const fallback = { from: 'semantic', reason: 'partial' }
  const custom: SearchProvider = {
    name: 'semantic',
    degradesToLiteral: true,
    async search() {
      return { matches: [], limited: false, unreadable: false, unreadableBooks: [], scanned: 0, fallback }
    },
  }
  const search = createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed,
    providerFor: async () => custom,
  })
  const result = await search({ bookId: book.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.deepEqual(
    [result.provider, result.mode, result.fallback, result.truncated],
    ['literal', 'literal', { ...fallback, cause: 'partial' }, true],
  )
})

test('provider_for_init_failure_runs_literal_and_relabels_result', async () => {
  const semantic: SearchProvider = {
    name: 'semantic',
    degradesToLiteral: true,
    async search() {
      return { matches: [], limited: false, unreadable: false, unreadableBooks: [], scanned: 0 }
    },
  }
  const search = createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed,
    provider: semantic,
    providerFor: async () => { throw new SearchProviderError('upstream busy', true) },
  })
  const result = await search({ bookId: book.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.deepEqual(
    [result.provider, result.mode, result.fallback?.from, result.fallback?.cause, result.truncated],
    ['literal', 'literal', 'semantic', 'unavailable', true],
  )
  assert.ok(result.matches.length > 0)
})
