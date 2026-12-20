import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { createSearchModule } from '../src/host/modules/search/index.ts'
import { createSemanticIndexBuilder } from '../src/host/modules/search/index-build.ts'
import { deleteSemanticIndex, pruneSemanticIndexes } from '../src/host/modules/search/index-store.ts'
import { EmbeddingError } from '../src/host/modules/search/embeddings.ts'
import { createSemanticSearchProvider } from '../src/host/modules/search/semantic.ts'
import { createHybridSearchProvider } from '../src/host/modules/search/hybrid.ts'
import {
  SearchProviderError, createLiteralSearchProvider, validateSearchProviderResult, type SearchProvider,
} from '../src/host/modules/search/provider.ts'
import { createSearch } from '../src/host/modules/search/service.ts'
import { ReaderError } from '../src/host/lib/errors.ts'
import { semanticConfigKey } from '../src/host/modules/search/semantic-config.ts'
import { bindRuntime } from '../src/client/runtime.ts'
import { IndexBuildView } from '../src/client/modules/privacy/IndexBuildView.ts'
import { zh } from '../src/client/locale/zh.ts'
import { makeLibrary } from './support/api-helpers.ts'
import { makeEmbeddingServer } from './support/embedding-server.ts'

const CHAPTERS = [{ id: 'c1', title: 'C', blocks: [{ type: 'p', text: '猫在窗台' }], chars: 4 }] as any
const FAST_CLIENT = { model: 'mock-embed', async embed() { return [[1, 0]] } }
const ENABLED = { read: async () => ({ enabled: true, consentedAt: '2026-12-14T00:00:00.000Z', consentedConfigKey: 'mock-key', config: null }) }

async function settle(builder: { status(): any }): Promise<any> {
  while (builder.status().running) await new Promise(resolve => setTimeout(resolve, 5))
  return builder.status()
}

test('builder_skips_book_deleted_after_membership_check', async t => {
  const { data } = await makeLibrary(t)
  const entry = { id: 'book1', contentKey: 'content1', supported: true } as any
  let reads = 0
  const builder = createSemanticIndexBuilder({
    dataDir: data,
    books: async () => {
      reads += 1
      // 第 3 次读取是构建前成员校验：完成删除清理后仍返回旧快照。
      if (reads === 3) {
        await deleteSemanticIndex(data, 'book1')
        return [entry]
      }
      return [entry]
    },
    ensureParsed: async () => ({ chapters: CHAPTERS }) as any,
    client: async () => FAST_CLIENT,
    settings: ENABLED,
  })
  await builder.start()
  const status = await settle(builder)
  assert.deepEqual([status.indexed, status.skipped, status.failed, status.done], [0, 1, 0, 1])
  assert.equal(existsSync(join(data, 'embeddings', 'book1.json')), false)
})

test('search_skips_build_for_removed_book', async t => {
  const server = await makeEmbeddingServer(t)
  const { data } = await makeLibrary(t)
  const config = { endpoint: `${server.url}/v1/embeddings`, model: 'mock-embed', apiKeyEnv: '' }
  const entries = ['book1', 'book2'].map(id => ({
    id, title: id, contentKey: `c-${id}`, path: `${id}.txt`, size: 10, supported: true,
  })) as any[]
  let current = [...entries]
  let parses = 0
  const search = createSearchModule({
    dataDir: data,
    resolveBook: async bookId => entries.find(entry => entry.id === bookId)!,
    libraryBooks: async () => current,
    ensureParsed: async book => {
      parses += 1
      current = current.filter(entry => entry.id !== book.id)
      await deleteSemanticIndex(data, book.id)
      await pruneSemanticIndexes(data, new Set(current.map(entry => entry.id)))
      return { chapters: CHAPTERS } as any
    },
    semantic: config,
  })
  await search.semanticSettings.write({
    enabled: true,
    consentedAt: '2026-12-14T00:00:00.000Z',
    consentedConfigKey: semanticConfigKey(config),
  })
  const chapter = await search.search({ bookId: 'book1', query: '猫在', scope: 'book', chapter: 'c1', mode: 'semantic' })
  const book = await search.search({ bookId: 'book2', query: '猫在', scope: 'book', mode: 'semantic' })
  assert.deepEqual(server.calls, [['猫在'], ['猫在']])
  assert.deepEqual([chapter.truncated, book.truncated], [true, true])
  assert.deepEqual([chapter.matches.length, book.matches.length], [0, 0])
  assert.deepEqual(
    [existsSync(join(data, 'embeddings', 'book1.json')), existsSync(join(data, 'embeddings', 'book2.json'))],
    [false, false],
  )
  assert.ok(parses >= 2)
})

test('prune_before_build_blocks_write', async t => {
  const { data } = await makeLibrary(t)
  const entry = { id: 'book1', contentKey: 'content1', supported: true } as any
  let reads = 0
  let pruned = false
  const builder = createSemanticIndexBuilder({
    dataDir: data,
    books: async () => {
      reads += 1
      // 第 3 次读取是构建前成员校验：prune 完成后仍返回旧快照。
      if (reads === 3) {
        await pruneSemanticIndexes(data, new Set())
        pruned = true
      }
      return [entry]
    },
    ensureParsed: async () => ({ chapters: CHAPTERS }) as any,
    client: async () => FAST_CLIENT,
    settings: ENABLED,
  })
  await builder.start()
  const status = await settle(builder)
  assert.equal(pruned, true)
  assert.deepEqual([status.indexed, status.skipped, status.failed, status.done], [0, 1, 0, 1])
  assert.equal(existsSync(join(data, 'embeddings', 'book1.json')), false)

  const server = await makeEmbeddingServer(t)
  const { data: searchData } = await makeLibrary(t)
  const config = { endpoint: `${server.url}/v1/embeddings`, model: 'mock-embed', apiKeyEnv: '' }
  const book = { id: 'book1', title: 'Book', contentKey: 'c1', path: 'b1.txt', size: 10, supported: true } as any
  let prunedSearch = false
  const search = createSearchModule({
    dataDir: searchData,
    resolveBook: async () => book,
    libraryBooks: async () => {
      if (!prunedSearch) {
        prunedSearch = true
        await pruneSemanticIndexes(searchData, new Set())
      }
      return [book]
    },
    ensureParsed: async () => ({ chapters: CHAPTERS }) as any,
    semantic: config,
  })
  await search.semanticSettings.write({
    enabled: true,
    consentedAt: '2026-12-14T00:00:00.000Z',
    consentedConfigKey: semanticConfigKey(config),
  })
  const result = await search.search({ bookId: 'book1', query: '猫在', scope: 'book', mode: 'semantic' })
  assert.equal(prunedSearch, true)
  assert.equal(result.truncated, true)
  assert.equal(result.matches.length, 0)
  assert.equal(existsSync(join(searchData, 'embeddings', 'book1.json')), false)
})

test('membership_failure_keeps_literal', async t => {
  const { data } = await makeLibrary(t)
  const book = { id: 'b1', title: 'Book', path: 'b1.txt', contentKey: 'c1', size: 10, supported: true } as any
  const chapters = [{ id: 'c1', title: 'Chapter', blocks: [{ type: 'p', text: '猫在窗台' }], chars: 4 }] as any
  const ensureParsed = async () => ({ chapters }) as any
  const literal = createLiteralSearchProvider(ensureParsed)
  const semantic = createSemanticSearchProvider({
    dataDir: data,
    client: async () => ({ model: 'mock-embed', async embed() { return [[1, 0]] } }),
    ensureParsed,
    books: async () => { throw new Error('library busy') },
  })
  const hybrid = createHybridSearchProvider(literal, semantic)
  const request = {
    query: '猫在', books: [book], maxResults: 5, contextBefore: 0, contextAfter: 0,
    normalized: false, applyBudget: false,
  }
  const hybridResult = await hybrid.search(request)
  assert.ok(hybridResult.matches.length > 0)
  assert.equal(hybridResult.limited, true)
  assert.equal(hybridResult.fallback?.from, 'hybrid')

  const search = createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed,
    provider: literal,
    providerFor: async mode => mode === 'semantic' ? semantic : hybrid,
  })
  const semanticResult = await search({ bookId: 'b1', query: '猫在', scope: 'book', mode: 'semantic' })
  assert.deepEqual([semanticResult.provider, semanticResult.mode, semanticResult.fallback?.from, semanticResult.truncated], ['literal', 'literal', 'semantic', true])
  assert.ok(semanticResult.matches.length > 0)

  const hybridServiceResult = await search({ bookId: 'b1', query: '猫在', scope: 'book', mode: 'hybrid' })
  assert.deepEqual([hybridServiceResult.provider, hybridServiceResult.mode, hybridServiceResult.fallback?.from, hybridServiceResult.truncated], ['literal', 'literal', 'hybrid', true])
  assert.ok(hybridServiceResult.matches.length > 0)
})

function collectText(node: any): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(collectText).join('')
  return collectText(node.children)
}

test('build_error_sanitized', async t => {
  const { data } = await makeLibrary(t)
  const entry = { id: 'book1', contentKey: 'content1', supported: true } as any
  const captured: unknown[] = []
  const builder = createSemanticIndexBuilder({
    dataDir: data,
    books: async () => [entry],
    ensureParsed: async () => { throw new Error('secret path /x') },
    client: async () => FAST_CLIENT,
    settings: ENABLED,
    onInternalError: error => { captured.push(error) },
  })
  await builder.start()
  const status = await settle(builder)
  assert.equal(status.failed, 1)
  assert.equal(status.error, 'internal')
  assert.equal(JSON.stringify(status).includes('secret path'), false)
  assert.ok(captured[0] instanceof Error && captured[0].message.includes('secret path'))

  const embedding = createSemanticIndexBuilder({
    dataDir: data,
    books: async () => [entry],
    ensureParsed: async () => ({ chapters: CHAPTERS }) as any,
    client: async () => ({
      model: 'mock-embed',
      async embed() { throw new EmbeddingError('upstream secret 503', true) },
    }),
    settings: ENABLED,
  })
  await embedding.start()
  const embeddingStatus = await settle(embedding)
  assert.equal(embeddingStatus.error, 'embedding-failed')
  assert.equal(embeddingStatus.error.includes('secret'), false)

  bindRuntime(name => {
    if (name === 'react') {
      return { createElement: (type: any, attrs: any, ...children: any[]) => ({ type, props: attrs ?? {}, children }) }
    }
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
  })
  const translate = (key: string) => (zh as Record<string, string>)[key] ?? key
  const view = (error: string | null) => IndexBuildView({
    t: translate,
    semantic: { configured: true, endpoint: '', endpointUrl: '', model: 'm', apiKeyEnv: '', enabled: true, totalBooks: 1 },
    caches: { translationEntries: 0, semanticBooks: 0, semanticBytes: 0 },
    build: { ...status, error },
    busy: false,
    onStart: async () => {},
    onCancel: async () => {},
  })
  assert.ok(collectText(view('internal')).includes(zh.privacyBuildError))
  assert.ok(collectText(view('secret path /x')).includes(zh.privacyBuildError))
  assert.equal(collectText(view('secret path /x')).includes('secret path'), false)
  assert.ok(collectText(view('cancelled')).includes(zh.privacyBuildCancelled))
  assert.ok(collectText(view('disabled')).includes(zh.privacyBuildStopped))
})

test('settings_read_fallback', async t => {
  const { data } = await makeLibrary(t)
  await mkdir(join(data, 'semantic-search.json'), { recursive: true })
  const book = { id: 'b1', title: 'Book', path: 'b1.txt', contentKey: 'c1', size: 10, supported: true } as any
  const chapters = [{ id: 'c1', title: 'Chapter', blocks: [{ type: 'p', text: '猫在窗台' }], chars: 4 }] as any
  const search = createSearchModule({
    dataDir: data,
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed: async () => ({ chapters }) as any,
    semantic: { endpoint: 'http://127.0.0.1:9/v1/embeddings', model: 'mock-embed', apiKeyEnv: '' },
  })
  const semantic = await search.search({ bookId: 'b1', query: '猫在', scope: 'book', mode: 'semantic' })
  const hybrid = await search.search({ bookId: 'b1', query: '猫在', scope: 'book', mode: 'hybrid' })
  const literal = await search.search({ bookId: 'b1', query: '猫在', scope: 'book', mode: 'literal' })
  assert.deepEqual([semantic.provider, semantic.mode, semantic.fallback?.from], ['literal', 'literal', 'semantic'])
  assert.match(semantic.fallback?.reason ?? '', /semantic settings read failed/)
  assert.ok(semantic.matches.length > 0)
  assert.deepEqual([hybrid.provider, hybrid.mode, hybrid.fallback?.from], ['literal', 'literal', 'hybrid'])
  assert.ok(hybrid.matches.length > 0)
  assert.deepEqual([literal.provider, literal.mode, literal.fallback], ['literal', 'literal', undefined])
  assert.deepEqual([semantic.truncated, hybrid.truncated, literal.truncated], [true, true, false])
  assert.ok(literal.matches.length > 0)
})

test('pdf_build_error_safe', async t => {
  const { data } = await makeLibrary(t)
  const entry = { id: 'book1', contentKey: 'content1', supported: true } as any
  const captured: unknown[] = []
  const builder = createSemanticIndexBuilder({
    dataDir: data,
    books: async () => [entry],
    ensureParsed: async () => { throw new ReaderError('pdf-too-many-pages', 'PDF 页数超过 2000 页上限（共 2001 页）') },
    client: async () => FAST_CLIENT,
    settings: ENABLED,
    onInternalError: error => { captured.push(error) },
  })
  await builder.start()
  const status = await settle(builder)
  assert.deepEqual([status.failed, status.error, captured.length], [1, 'pdf-too-many-pages', 0])
  assert.equal(JSON.stringify(status).includes('2001'), false)
  bindRuntime(name => {
    if (name === 'react') {
      return { createElement: (type: any, attrs: any, ...children: any[]) => ({ type, props: attrs ?? {}, children }) }
    }
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
  })
  const translate = (key: string) => (zh as Record<string, string>)[key] ?? key
  const view = IndexBuildView({
    t: translate,
    semantic: { configured: true, endpoint: '', endpointUrl: '', model: 'm', apiKeyEnv: '', enabled: true, totalBooks: 1 },
    caches: { translationEntries: 0, semanticBooks: 0, semanticBytes: 0 },
    build: status,
    busy: false,
    onStart: async () => {},
    onCancel: async () => {},
  })
  assert.ok(collectText(view).includes(zh.privacyBuildBookTooLarge))
})

test('fallback_validated', () => {
  const request = { query: 'x', books: [], maxResults: 5, contextBefore: 0, contextAfter: 0, normalized: false, applyBudget: false }
  const result = (fallback?: unknown) => ({
    matches: [], limited: false, unreadable: false, unreadableBooks: [], scanned: 0,
    ...(fallback === undefined ? {} : { fallback }),
  })
  for (const fallback of [
    { from: 'semantic', reason: 'timeout' },
    { from: 'hybrid', reason: 'timeout' },
    { from: 'composite', reason: 'partial' },
  ]) {
    assert.deepEqual(validateSearchProviderResult(result(fallback), request).fallback, fallback)
  }
  assert.equal(validateSearchProviderResult(result(), request).fallback, undefined)
  for (const fallback of [
    null, 'semantic', [], { from: 'semantic' }, { reason: 'x' },
    { from: '', reason: 'x' }, { from: '   ', reason: 'x' }, { from: 7, reason: 'x' }, { from: 'semantic', reason: 7 },
  ]) {
    assert.throws(() => validateSearchProviderResult(result(fallback), request), SearchProviderError)
    assert.throws(() => validateSearchProviderResult(result(fallback), request), /fallback/)
  }
})

test('invalid_fallback_rejected', async () => {
  const provider: SearchProvider = {
    name: 'composite',
    async search() {
      return { matches: [], limited: false, unreadable: false, unreadableBooks: [], scanned: 0, fallback: { from: '   ', reason: 'x' } } as any
    },
  }
  const search = createSearch({
    resolveBook: async () => ({} as any),
    libraryBooks: async () => [],
    ensureParsed: async () => { throw new Error('unused') },
    provider,
  })
  await assert.rejects(
    () => search({ query: '目标' }),
    (error: any) => error.code === 'search-provider-invalid' && error.retryable === false,
  )
})

const FB_BOOK = { id: 'b1', title: 'Book', path: 'b1.txt', contentKey: 'c1', size: 10, supported: true } as any
const FB_CHAPTERS = [{ id: 'c1', title: 'Chapter', blocks: [{ type: 'p', text: '猫在窗台' }], chars: 4 }] as any
const fbParsed = async () => ({ chapters: FB_CHAPTERS }) as any

test('custom_fallback_accepted', async () => {
  const fallback = { from: 'composite', reason: 'partial' }
  const provider: SearchProvider = {
    name: 'composite',
    async search() { return { matches: [], limited: false, unreadable: false, unreadableBooks: [], scanned: 0, fallback } },
  }
  const search = createSearch({ resolveBook: async () => FB_BOOK, libraryBooks: async () => [FB_BOOK], ensureParsed: fbParsed, provider })
  const result = await search({ query: '目标' })
  assert.deepEqual(
    [result.provider, result.mode, result.fallback, result.truncated],
    ['composite', 'literal', { ...fallback, cause: 'partial' }, true],
  )
})

test('selection_retry', async () => {
  const search = (error: unknown) => createSearch({
    resolveBook: async () => FB_BOOK, libraryBooks: async () => [FB_BOOK], ensureParsed: fbParsed,
    providerFor: async () => { throw error },
  })
  const run = (error: unknown, mode: string) => search(error)({ bookId: 'b1', query: '猫在', scope: 'book', mode })
  for (const mode of ['literal', 'semantic', 'hybrid']) {
    for (const error of [new Error('bad config'), new SearchProviderError('bad key', false)]) {
      await assert.rejects(() => run(error, mode), (failure: any) => failure.code === 'search-provider-invalid' && failure.retryable === false)
    }
  }
  await assert.rejects(
    () => run(new SearchProviderError('busy', true), 'literal'),
    (failure: any) => failure.code === 'search-provider-unavailable' && failure.retryable === true,
  )
  for (const mode of ['semantic', 'hybrid']) {
    const result = await run(new SearchProviderError('busy', true), mode)
    assert.deepEqual([result.provider, result.mode, result.fallback?.from, result.truncated], ['literal', 'literal', mode, true])
  }
})

