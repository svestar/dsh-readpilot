import test from 'node:test'
import assert from 'node:assert/strict'
import type { Book } from '../src/host/modules/library/book.ts'
import { createSearch } from '../src/host/modules/search/service.ts'
import { SearchProviderError, validateSearchProviderResult } from '../src/host/modules/search/provider.ts'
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

const validMatch = {
  bookId: book.id,
  bookTitle: book.title,
  chapterId: 'c001',
  chapterTitle: '第一章',
  offset: 0,
  snippet: 'x',
  locator: 'book-1:c001:0',
  jumpUrl: '/jump',
  source: {
    location: { bookId: book.id, chapterId: 'c001', offset: 0 },
    bookTitle: book.title,
    chapterTitle: '第一章',
    jumpUrl: '/jump',
  },
}

const scopeRequest = {
  query: 'x',
  books: [book],
  chapterId: 'c001',
  maxResults: 20,
  contextBefore: 60,
  contextAfter: 120,
  normalized: false,
  applyBudget: false,
}

function envelope(matches: unknown[], unreadableBooks: unknown[] = []) {
  return { matches, limited: false, unreadable: unreadableBooks.length > 0, unreadableBooks, scanned: 1 }
}

test('search_provider_rejects_out_of_scope_results', () => {
  assert.throws(
    () => validateSearchProviderResult(envelope([{
      ...validMatch,
      bookId: 'book-2',
      source: { ...validMatch.source, location: { ...validMatch.source.location, bookId: 'book-2' } },
    }]), scopeRequest),
    /outside the requested scope/,
  )
  assert.throws(
    () => validateSearchProviderResult(envelope([{
      ...validMatch,
      chapterId: 'c002',
      source: { ...validMatch.source, location: { ...validMatch.source.location, chapterId: 'c002' } },
    }]), scopeRequest),
    /outside the requested chapter/,
  )
  assert.throws(
    () => validateSearchProviderResult(envelope([], [{ bookId: 'book-2', bookTitle: 'other' }]), scopeRequest),
    /outside the requested scope/,
  )
  assert.throws(
    () => validateSearchProviderResult(envelope([{
      ...validMatch,
      source: { ...validMatch.source, bookTitle: 'other' },
    }]), scopeRequest),
    /source\.bookTitle must match/,
  )
})

test('search_provider_rejects_invalid_metadata', () => {
  assert.throws(
    () => validateSearchProviderResult(envelope([{
      ...validMatch,
      source: { ...validMatch.source, jumpUrl: '/other' },
    }]), scopeRequest),
    /source\.jumpUrl must match/,
  )
  assert.throws(
    () => validateSearchProviderResult(envelope([{
      ...validMatch,
      source: { ...validMatch.source, locator: 'book-1:c001:99' },
    }]), scopeRequest),
    /source\.locator must match/,
  )
  assert.doesNotThrow(() => validateSearchProviderResult(envelope([{
    ...validMatch,
    source: { ...validMatch.source, locator: validMatch.locator },
  }]), scopeRequest))
  assert.throws(
    () => validateSearchProviderResult(envelope([{
      ...validMatch,
      source: { ...validMatch.source, quote: '   ' },
    }]), scopeRequest),
    /source\.quote must not be blank/,
  )
  assert.throws(
    () => validateSearchProviderResult({
      matches: [],
      limited: false,
      unreadable: false,
      unreadableBooks: [{ bookId: book.id, bookTitle: book.title }],
      scanned: 1,
    }, scopeRequest),
    /unreadable must match/,
  )
  assert.throws(
    () => validateSearchProviderResult({
      matches: [],
      limited: false,
      unreadable: true,
      unreadableBooks: [],
      scanned: 1,
    }, scopeRequest),
    /unreadable must match/,
  )
  assert.throws(
    () => validateSearchProviderResult(envelope(Array.from({ length: 21 }, () => validMatch)), scopeRequest),
    /more matches or scanned books/,
  )
  assert.throws(
    () => validateSearchProviderResult({
      matches: [],
      limited: false,
      unreadable: false,
      unreadableBooks: [],
      scanned: 2,
    }, scopeRequest),
    /more matches or scanned books/,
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

test('search_provider_for_custom_fallback_keeps_source', async () => {
  for (const [name, mode] of [['composite', 'literal'], ['semantic', 'semantic']] as const) {
    const fallback = { from: `${name}-source`, reason: 'partial' }
    const custom: SearchProvider = {
      name,
      async search() {
        return { matches: [], limited: false, unreadable: false, unreadableBooks: [], scanned: 0, fallback }
      },
    }
    const search = createSearch({
      resolveBook: async () => book,
      libraryBooks: async () => [book],
      ensureParsed: async () => {
        throw new Error('literal provider should not run')
      },
      providerFor: async () => custom,
    })
    const result = await search({ query: '目标', mode: name === 'semantic' ? 'semantic' : 'literal' })
    assert.deepEqual(
      [result.provider, result.mode, result.fallback, result.truncated],
      [name, mode, { ...fallback, cause: 'partial' }, true],
    )
  }
})

test('search_provider_rejects_invalid_fallback_cause', () => {
  const withFallback = (fallback: unknown) => ({
    matches: [],
    limited: false,
    unreadable: false,
    unreadableBooks: [],
    scanned: 1,
    fallback,
  })
  assert.throws(
    () => validateSearchProviderResult(withFallback({ from: 'hybrid', reason: 'x', cause: 'broken' }), scopeRequest),
    /result\.fallback\.cause must be unavailable or partial/,
  )
  assert.throws(
    () => validateSearchProviderResult(withFallback({ from: 'hybrid', reason: 'x', cause: 1 }), scopeRequest),
    /result\.fallback\.cause must be unavailable or partial/,
  )
  for (const cause of ['unavailable', 'partial']) {
    assert.doesNotThrow(() => validateSearchProviderResult(withFallback({ from: 'hybrid', reason: 'x', cause }), scopeRequest))
  }
})
