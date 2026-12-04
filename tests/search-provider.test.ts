import test from 'node:test'
import assert from 'node:assert/strict'
import type { Book } from '../src/host/modules/library/book.ts'
import { createSearch } from '../src/host/modules/search/service.ts'
import { SearchProviderError } from '../src/host/modules/search/provider.ts'
import type { SearchProvider } from '../src/host/modules/search/provider.ts'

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

test('search_uses_an_injected_provider', async () => {
  let received = ''
  const provider: SearchProvider = {
    name: 'fake',
    async search(request) {
      received = request.query
      return {
        matches: [{
          bookId: book.id,
          bookTitle: book.title,
          chapterId: 'c001',
          chapterTitle: '第一章',
          offset: 0,
          snippet: 'provider snippet',
          locator: 'book-1:c001:0',
          jumpUrl: '/jump',
          source: {
            location: { bookId: book.id, chapterId: 'c001', offset: 0 },
            bookTitle: book.title,
            chapterTitle: '第一章',
            jumpUrl: '/jump',
          },
        }],
        limited: false,
        unreadable: false,
        unreadableBooks: [],
        scanned: 1,
      }
    },
  }
  const search = createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed: async () => {
      throw new Error('literal provider should not run')
    },
    provider,
  })
  const result = await search({ query: '目标' })
  assert.equal(received, '目标')
  assert.equal(result.matches[0].snippet, 'provider snippet')
  assert.equal(result.scope, 'library')
  assert.equal(result.provider, 'fake')
})

function providerSearch(provider: SearchProvider) {
  return createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed: async () => {
      throw new Error('literal provider should not run')
    },
    provider,
  })
}

test('search_provider_errors_are_not_retryable_by_default', async () => {
  const search = providerSearch({
    name: 'broken',
    async search() {
      throw new Error('bad configuration')
    },
  })
  await assert.rejects(
    () => search({ query: '目标' }),
    (error: any) => error.code === 'search-provider-invalid'
      && error.retryable === false
      && /broken/.test(error.message)
      && /bad configuration/.test(error.message),
  )
})

test('search_provider_transient_errors_are_retryable', async () => {
  const search = providerSearch({
    name: 'busy',
    async search() {
      throw new SearchProviderError('upstream timeout', true)
    },
  })
  await assert.rejects(
    () => search({ query: '目标' }),
    (error: any) => error.code === 'search-provider-unavailable'
      && error.retryable === true
      && /busy/.test(error.message),
  )
})

test('search_provider_invalid_results_are_rejected', async () => {
  const search = providerSearch({
    name: 'malformed',
    async search() {
      return { matches: [] } as any
    },
  })
  await assert.rejects(
    () => search({ query: '目标' }),
    (error: any) => error.code === 'search-provider-invalid' && error.retryable === false,
  )
})

test('search_provider_rejects_malformed_matches', async () => {
  const search = providerSearch({
    name: 'malformed-match',
    async search() {
      return {
        matches: [{ bad: true }],
        limited: false,
        unreadable: false,
        unreadableBooks: [],
        scanned: 1,
      } as any
    },
  })
  await assert.rejects(
    () => search({ query: '目标' }),
    (error: any) => error.code === 'search-provider-invalid',
  )
})

test('search_provider_rejects_malformed_unreadable_books', async () => {
  const search = providerSearch({
    name: 'malformed-unreadable',
    async search() {
      return {
        matches: [],
        limited: false,
        unreadable: true,
        unreadableBooks: [{ bad: true }],
        scanned: 1,
      } as any
    },
  })
  await assert.rejects(
    () => search({ query: '目标' }),
    (error: any) => error.code === 'search-provider-invalid',
  )
})
