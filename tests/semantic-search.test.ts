import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createApp } from '../src/host/app.ts'
import { createSearchModule } from '../src/host/modules/search/index.ts'
import { chapterChunks } from '../src/host/modules/search/index-store.ts'
import { createHybridSearchProvider } from '../src/host/modules/search/hybrid.ts'
import { createLiteralSearchProvider } from '../src/host/modules/search/provider.ts'
import { createSemanticSearchProvider } from '../src/host/modules/search/semantic.ts'
import { semanticConfigKey } from '../src/host/modules/search/semantic-config.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'
import { makeEmbeddingServer } from './support/embedding-server.ts'

const CATS = '第一章 猫\n\n猫在窗台晒太阳，猫很安静。\n\n第二章 天气\n\n今天天气很好。'
const WEATHER = '第一章 天气\n\n今天天气很好，适合出门。\n\n第二章 历史\n\n历史很长。'

async function configuredApp(t: any, serverUrl: string) {
  const { library, data } = await makeLibrary(t)
  await rm(join(library, 'demo.txt'))
  await writeFile(join(library, 'cats.txt'), CATS, 'utf8')
  await writeFile(join(library, 'weather.txt'), WEATHER, 'utf8')
  const app = createApp({
    dataDir: data,
    ctx: fakeContext(),
    semanticSearch: { endpoint: `${serverUrl}/v1/embeddings`, model: 'mock-embed', apiKeyEnv: '' },
  })
  await app.api.configureLibrary({ path: library })
  const state = await app.api.state()
  const cats = state.books.find(book => book.title.startsWith('cats'))
  const weather = state.books.find(book => book.title.startsWith('weather'))
  assert.ok(cats)
  assert.ok(weather)
  return { app, data, library, cats, weather }
}

async function enable(app: any): Promise<void> {
  await app.router.handle('privacyConsent', { capability: 'semantic-search', granted: true })
  await app.router.handle('privacySetSemantic', { enabled: true })
}

test('semantic_search_indexes_book_and_returns_locators', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, data, cats } = await configuredApp(t, server.url)
  await enable(app)
  const result = await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.equal(result.provider, 'semantic')
  assert.ok(result.matches.length > 0)
  const first = result.matches[0]
  assert.equal(first.kind, 'text')
  assert.equal(first.bookId, cats.id)
  assert.ok(first.snippet.includes('猫'))
  assert.ok(first.locator.startsWith(`${cats.id}:`))
  assert.equal(typeof first.jumpUrl, 'string')
  assert.ok(existsSync(join(data, 'embeddings', `${cats.id}.json`)))
  assert.ok(server.calls.length >= 2)
  assert.deepEqual(server.calls[0], ['猫在'])
  assert.ok(server.calls.flat().some(text => text.includes('猫在窗台')))
})

test('semantic_search_falls_back_to_literal_when_disabled', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, cats } = await configuredApp(t, server.url)
  const result = await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.equal(result.provider, 'literal')
  assert.ok(result.matches.length > 0)
  assert.equal(server.calls.length, 0)
})

test('semantic_search_requires_consent_and_configuration', async t => {
  const server = await makeEmbeddingServer(t)
  const { app } = await configuredApp(t, server.url)
  await assert.rejects(
    () => app.router.handle('privacySetSemantic', { enabled: true }),
    (error: any) => error.code === 'privacy-consent-required',
  )
  await assert.rejects(
    () => app.router.handle('privacyConsent', { capability: 'translation', granted: true }),
    (error: any) => error.code === 'privacy-consent-unsupported',
  )
  const { root, library, data } = await makeLibrary(t)
  const bare = createApp({ dataDir: data, ctx: fakeContext() })
  await bare.api.configureLibrary({ path: library })
  await assert.rejects(
    () => bare.router.handle('privacyConsent', { capability: 'semantic-search', granted: true }),
    (error: any) => error.code === 'semantic-search-unconfigured',
  )
  void root
})

test('revoking_consent_disables_semantic_search', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, cats } = await configuredApp(t, server.url)
  await enable(app)
  const before = await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.equal(before.provider, 'semantic')
  await app.router.handle('privacyConsent', { capability: 'semantic-search', granted: false })
  const after = await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.equal(after.provider, 'literal')
  const state: any = await app.router.handle('privacyState', {})
  assert.equal(state.semantic.enabled, false)
  assert.equal(state.capabilities.find((item: any) => item.id === 'semantic-search').consentedAt, null)
})

test('library_scope_uses_existing_indexes_only', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, cats, weather } = await configuredApp(t, server.url)
  await enable(app)
  await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' })
  server.calls.length = 0
  const result = await app.api.search({ query: '天气', scope: 'library', mode: 'semantic' })
  assert.equal(result.provider, 'semantic')
  assert.equal(result.booksScanned, 2)
  assert.equal(result.booksTotal, 2)
  assert.equal(result.truncated, true)
  assert.ok(result.matches.every((match: any) => match.bookId === cats.id))
  assert.ok(!server.calls.flat().some(text => text.includes('今天天气很好，适合出门')))
  assert.ok(weather.id)
})

test('single_book_library_does_not_build_index_for_library_scope', async t => {
  const server = await makeEmbeddingServer(t)
  const { library, data } = await makeLibrary(t)
  await rm(join(library, 'demo.txt'))
  await writeFile(join(library, 'cats.txt'), CATS, 'utf8')
  const app = createApp({
    dataDir: data,
    ctx: fakeContext(),
    semanticSearch: { endpoint: `${server.url}/v1/embeddings`, model: 'mock-embed', apiKeyEnv: '' },
  })
  await app.api.configureLibrary({ path: library })
  await enable(app)
  server.calls.length = 0
  const libraryResult = await app.api.search({ query: '猫在', scope: 'library', mode: 'semantic' })
  assert.equal(libraryResult.provider, 'semantic')
  assert.equal(libraryResult.booksScanned, 1)
  assert.equal(libraryResult.truncated, true)
  assert.equal(libraryResult.matches.length, 0)
  assert.deepEqual(server.calls, [['猫在']])
  const state = await app.api.state()
  const book = state.books[0]
  const bookResult = await app.api.search({ bookId: book.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.equal(bookResult.provider, 'semantic')
  assert.ok(bookResult.matches.length > 0)
  assert.ok(server.calls.length > 1)
  assert.ok(existsSync(join(data, 'embeddings', `${book.id}.json`)))
})

test('semantic_index_rebuilds_after_content_change', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, library, cats } = await configuredApp(t, server.url)
  await enable(app)
  await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' })
  const firstCalls = server.calls.length
  await writeFile(join(library, 'cats.txt'), `${CATS}\n\n第三章 新章\n\n新的猫故事，猫又来了。`, 'utf8')
  await app.api.rescan()
  const result = await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.equal(result.provider, 'semantic')
  assert.ok(server.calls.length > firstCalls)
  assert.ok(server.calls.flat().some(text => text.includes('新的猫故事')))
})

test('semantic_is_opt_in_and_defaults_to_literal', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, cats } = await configuredApp(t, server.url)
  await enable(app)
  const result = await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book' })
  assert.equal(result.provider, 'literal')
  assert.equal(result.mode, 'literal')
  assert.equal(server.calls.length, 0)
})

test('hybrid_supplements_sparse_literal_results', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, cats } = await configuredApp(t, server.url)
  await enable(app)
  const result = await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'hybrid' })
  assert.equal(result.provider, 'hybrid')
  assert.equal(result.mode, 'hybrid')
  assert.ok(result.matches.length > 0)
  assert.ok(server.calls.length > 0)
})

test('chapter_chunks_skip_blank_text', () => {
  assert.deepEqual(chapterChunks('c1', ''), [])
  assert.deepEqual(chapterChunks('c1', '   \n\n'), [])
  assert.equal(chapterChunks('c1', '正文').length, 1)
  assert.equal(chapterChunks('c1', `A${' '.repeat(2_000)}`).length, 1)
})

test('hybrid_reports_truncation_when_merged_results_exceed_limit', async () => {
  const match = (offset: number) => ({
    bookId: 'b1', bookTitle: 'Book', chapterId: 'c1', chapterTitle: 'Chapter',
    offset, snippet: 's', locator: `b1:c1:${offset}`, jumpUrl: '/jump',
    source: { location: { bookId: 'b1', chapterId: 'c1', offset }, bookTitle: 'Book', quote: 's' },
  }) as any
  const literal = {
    name: 'literal',
    async search() {
      return { matches: [match(0), match(1)], limited: false, unreadable: false, unreadableBooks: [], scanned: 1 }
    },
  }
  const semantic = {
    name: 'semantic',
    async search(request: any) {
      return {
        matches: Array.from({ length: Math.min(40, request.maxResults) }, (_, index) => match(10 + index)),
        limited: false,
        unreadable: false,
        unreadableBooks: [],
        scanned: 1,
      }
    },
  }
  const hybrid = createHybridSearchProvider(literal, semantic)
  const result = await hybrid.search({
    query: 'q', books: [], maxResults: 20, contextBefore: 0, contextAfter: 0,
    normalized: false, applyBudget: false,
  })
  assert.equal(result.matches.length, 20)
  assert.equal(result.limited, true)
})

test('literal_search_does_not_report_truncation_at_exact_limit', async () => {
  const provider = createLiteralSearchProvider(async () => ({
    chapters: [{ id: 'c1', title: 'Chapter', blocks: [{ type: 'p', text: 'a a' }] }],
  }) as any)
  const result = await provider.search({
    query: 'a',
    books: [{ id: 'b1', title: 'Book', size: 10 }] as any,
    maxResults: 2,
    contextBefore: 0,
    contextAfter: 0,
    normalized: false,
    applyBudget: false,
  })
  assert.equal(result.matches.length, 2)
  assert.equal(result.limited, false)
})

test('base_config_change_requires_fresh_semantic_consent', async t => {
  const firstServer = await makeEmbeddingServer(t)
  const secondServer = await makeEmbeddingServer(t)
  const { app, data, library, cats } = await configuredApp(t, firstServer.url)
  await enable(app)
  await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' })
  await app.dispose()

  const next = createApp({
    dataDir: data,
    ctx: fakeContext(),
    semanticSearch: { endpoint: `${secondServer.url}/v1/embeddings`, model: 'next-model', apiKeyEnv: '' },
  })
  await next.api.configureLibrary({ path: library })
  const state: any = await next.router.handle('privacyState', {})
  assert.equal(state.semantic.enabled, false)
  assert.equal(state.capabilities.find((item: any) => item.id === 'semantic-search').consentedAt, null)
  secondServer.calls.length = 0
  const result = await next.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.equal(result.provider, 'literal')
  assert.equal(secondServer.calls.length, 0)
  await next.dispose()
})

test('semantic_embedding_stops_after_consent_is_disabled', async t => {
  const { data } = await makeLibrary(t)
  const config = { endpoint: 'http://127.0.0.1:9/v1/embeddings', model: 'mock-embed', apiKeyEnv: '' }
  const search = createSearchModule({
    dataDir: data,
    resolveBook: async () => { throw new Error('unused') },
    libraryBooks: async () => [],
    ensureParsed: async () => { throw new Error('unused') },
    semantic: config,
  })
  const client = await search.semanticClient()
  await search.semanticSettings.write({
    enabled: true,
    consentedAt: '2026-12-14T00:00:00.000Z',
    consentedConfigKey: semanticConfigKey(config),
  })
  await search.semanticSettings.write({ enabled: false })
  await assert.rejects(
    () => client.embed(['still here']),
    (error: any) => /disabled|revoked/.test(error.message),
  )
})

test('semantic_provider_failure_falls_back_to_literal_with_notice', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, cats } = await configuredApp(t, server.url)
  await enable(app)
  server.setStatus(503)
  const result = await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.equal(result.provider, 'literal')
  assert.equal(result.fallback?.from, 'semantic')
  assert.match(result.fallback?.reason ?? '', /503/)
  assert.ok(result.matches.length > 0)
})

test('duplicate_delete_removes_semantic_index', async t => {
  const server = await makeEmbeddingServer(t)
  const { library, data } = await makeLibrary(t)
  await rm(join(library, 'demo.txt'))
  await writeFile(join(library, 'cats.txt'), CATS, 'utf8')
  await writeFile(join(library, 'cats-copy.txt'), CATS, 'utf8')
  const app = createApp({
    dataDir: data,
    ctx: fakeContext(),
    semanticSearch: { endpoint: `${server.url}/v1/embeddings`, model: 'mock-embed', apiKeyEnv: '' },
  })
  await app.api.configureLibrary({ path: library })
  await enable(app)
  const state = await app.api.state()
  const duplicate = state.books.find(book => book.duplicateOf)
  assert.ok(duplicate)
  await app.api.search({ bookId: duplicate.id, query: '猫在', scope: 'book', mode: 'semantic' })
  const indexFile = join(data, 'embeddings', `${duplicate.id}.json`)
  assert.ok(existsSync(indexFile))
  await app.api.deleteDuplicate({ bookId: duplicate.id })
  assert.equal(existsSync(indexFile), false)
})

test('rescan_prunes_indexes_for_removed_books', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, data, library, cats } = await configuredApp(t, server.url)
  await enable(app)
  await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' })
  const indexFile = join(data, 'embeddings', `${cats.id}.json`)
  assert.ok(existsSync(indexFile))
  await rm(join(library, 'cats.txt'))
  await app.api.rescan()
  assert.equal(existsSync(indexFile), false)
})

test('malformed_vectors_fail_the_provider_request', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, cats } = await configuredApp(t, server.url)
  await enable(app)
  server.setMalformed(true)
  await assert.rejects(
    () => app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' }),
    (error: any) => error.code === 'search-provider-invalid',
  )
})

test('chapter_scope_embeds_only_requested_chapter_without_persisting', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, data, cats } = await configuredApp(t, server.url)
  await enable(app)
  server.calls.length = 0
  const result = await app.api.search({
    bookId: cats.id,
    query: '很好',
    scope: 'book',
    chapter: '第二章 天气',
    mode: 'semantic',
  })
  assert.equal(result.provider, 'semantic')
  assert.deepEqual(server.calls[0], ['很好'])
  const sent = server.calls.slice(1).flat()
  assert.ok(sent.some(text => text.includes('今天天气很好')))
  assert.ok(!sent.some(text => text.includes('猫在窗台')))
  assert.ok(result.matches.every((match: any) => match.chapterTitle.includes('天气')))
  assert.equal(existsSync(join(data, 'embeddings', `${cats.id}.json`)), false)
  const full = await app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.equal(full.provider, 'semantic')
  assert.ok(server.calls.flat().some(text => text.includes('猫在窗台')))
  assert.ok(existsSync(join(data, 'embeddings', `${cats.id}.json`)))
})

test('invalid_embedding_indexes_fail_the_provider_request', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, cats } = await configuredApp(t, server.url)
  await enable(app)
  server.setIndexes([0, 0])
  await assert.rejects(
    () => app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' }),
    (error: any) => error.code === 'search-provider-invalid',
  )
  server.setIndexes([0, 9])
  await assert.rejects(
    () => app.api.search({ bookId: cats.id, query: '猫在', scope: 'book', mode: 'semantic' }),
    (error: any) => error.code === 'search-provider-invalid',
  )
})

test('degrade_flag', () => {
  const unused = async () => { throw new Error('unused') }
  const literal = createLiteralSearchProvider(unused)
  const semantic = createSemanticSearchProvider({
    dataDir: '', client: async () => ({ model: 'mock', async embed() { return [] } }),
    ensureParsed: unused, books: async () => [],
  })
  assert.equal(createHybridSearchProvider(literal, semantic).degradesToLiteral, true)
  assert.equal(semantic.degradesToLiteral, true)
})
