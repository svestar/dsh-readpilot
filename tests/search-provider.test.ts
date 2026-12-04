import test from 'node:test'
import assert from 'node:assert/strict'
import type { Book } from '../src/host/modules/library/book.ts'
import { createSearch } from '../src/host/modules/search/service.ts'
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

test('search_provider_errors_are_visible', async () => {
  const provider: SearchProvider = {
    name: 'broken',
    async search() {
      throw new Error('upstream down')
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
  await assert.rejects(
    () => search({ query: '目标' }),
    (error: any) => error.code === 'search-provider-failed'
      && error.retryable === true
      && /broken/.test(error.message)
      && /upstream down/.test(error.message),
  )
})
