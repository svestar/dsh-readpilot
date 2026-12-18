import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/host/app.ts'
import { EmbeddingError } from '../src/host/modules/search/embeddings.ts'
import { createSemanticIndexBuilder } from '../src/host/modules/search/index-build.ts'
import {
  buildSemanticIndex, clearSemanticIndexes, deleteSemanticIndex,
  loadSemanticIndex, pruneSemanticIndexes, type SemanticIndexTestHooks,
} from '../src/host/modules/search/index-store.ts'
import { enqueueWrite } from '../src/host/lib/write-queue.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'
import { makeEmbeddingServer } from './support/embedding-server.ts'

const CATS = '第一章 猫\n\n猫在窗台晒太阳，猫很安静。\n\n第二章 天气\n\n今天天气很好。'
const WEATHER = '第一章 天气\n\n今天天气很好，适合出门。\n\n第二章 历史\n\n历史很长。'
const BOOK = { id: 'book1', contentKey: 'content1' } as any
const CHAPTERS = [{ id: 'c1', title: 'C', blocks: [{ type: 'p', text: '猫在窗台' }], chars: 4 }] as any
const FAST_CLIENT = { model: 'mock-embed', async embed() { return [[1, 0]] } }
const ENABLED = { read: async () => ({ enabled: true, consentedAt: '2026-12-14T00:00:00.000Z', consentedConfigKey: 'mock-key', config: null }) }

const bookEntry = (id = 'book1', contentKey = 'content1'): any => ({ id, contentKey, supported: true })

async function tempDir(t: any): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

function deferred<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(wait => { resolve = wait })
  return { promise, resolve }
}

async function settle(builder: { status(): any }): Promise<any> {
  while (builder.status().running) await new Promise(resolve => setTimeout(resolve, 5))
  return builder.status()
}

function makeBuilder(dir: string, overrides: any = {}) {
  return createSemanticIndexBuilder({
    dataDir: dir,
    books: async () => [bookEntry()],
    ensureParsed: async () => ({ chapters: CHAPTERS }) as any,
    client: async () => FAST_CLIENT,
    settings: ENABLED,
    ...overrides,
  })
}

async function makeApp(t: any, serverUrl: string) {
  const { library, data } = await makeLibrary(t)
  await rm(join(library, 'demo.txt'))
  await writeFile(join(library, 'cats.txt'), CATS, 'utf8')
  await writeFile(join(library, 'weather.txt'), WEATHER, 'utf8')
  const app = createApp({ dataDir: data, ctx: fakeContext() })
  await app.api.configureLibrary({ path: library })
  await app.router.handle('privacySetSemanticConfig', { endpoint: `${serverUrl}/v1/embeddings`, model: 'mock-embed', apiKeyEnv: '' })
  return { app, data, library }
}

async function enable(app: any): Promise<void> {
  await app.router.handle('privacyConsent', { capability: 'semantic-search', granted: true })
  await app.router.handle('privacySetSemantic', { enabled: true })
}

async function waitForBuild(app: any): Promise<any> {
  const started = Date.now()
  while (Date.now() - started < 5_000) {
    const state: any = await app.router.handle('privacyState', {})
    if (!state.indexBuild.running) return state
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  throw new Error('index build did not finish')
}

test('semantic_config_from_ui_enables_provider_without_restart', async t => {
  const server = await makeEmbeddingServer(t)
  const { app } = await makeApp(t, server.url)
  const state: any = await app.router.handle('privacyState', {})
  assert.equal(state.semantic.configured, true)
  assert.equal(state.semantic.endpoint, server.url)
  assert.equal(state.semantic.endpointUrl, `${server.url}/v1/embeddings`)
  assert.equal(state.semantic.model, 'mock-embed')
  assert.equal(state.semantic.enabled, false)
})
test('semantic_config_change_revokes_consent_and_disables', async t => {
  const server = await makeEmbeddingServer(t)
  const { app } = await makeApp(t, server.url)
  await enable(app)
  const changed: any = await app.router.handle('privacySetSemanticConfig', {
    endpoint: `${server.url}/v1/embeddings`,
    model: 'another-model',
    apiKeyEnv: '',
  })
  assert.equal(changed.semantic.model, 'another-model')
  assert.equal(changed.semantic.enabled, false)
  assert.equal(changed.capabilities.find((item: any) => item.id === 'semantic-search').consentedAt, null)
})
test('semantic_config_rejects_invalid_endpoint', async t => {
  const { app } = await makeApp(t, (await makeEmbeddingServer(t)).url)
  await assert.rejects(() => app.router.handle('privacySetSemanticConfig', { endpoint: 'ftp://example.com/x', model: 'm', apiKeyEnv: '' }), (error: any) => error.code === 'semantic-search-invalid-endpoint')
})
test('semantic_build_requires_enabled_search', async t => {
  const { app } = await makeApp(t, (await makeEmbeddingServer(t)).url)
  await assert.rejects(() => app.router.handle('semanticBuildIndex', {}), (error: any) => error.code === 'semantic-disabled')
})
test('semantic_build_indexes_library_and_reports_progress', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, data } = await makeApp(t, server.url)
  await enable(app)
  await app.router.handle('semanticBuildIndex', {})
  const state = await waitForBuild(app)
  assert.deepEqual([state.indexBuild.indexed, state.indexBuild.skipped, state.indexBuild.failed, state.indexBuild.done, state.indexBuild.total, state.caches.semanticBooks], [2, 0, 0, 2, 2, 2])
  assert.equal(state.indexBuild.indexed + state.indexBuild.skipped + state.indexBuild.failed, state.indexBuild.done)
  for (const book of (await app.api.state()).books) assert.ok(existsSync(join(data, 'embeddings', `${book.id}.json`)))
  await app.router.handle('semanticBuildIndex', {})
  const second = await waitForBuild(app)
  assert.equal(second.indexBuild.indexed, 0)
  assert.equal(second.indexBuild.skipped, 2)
})
test('semantic_index_rebuilds_when_provider_changes_with_same_model', async t => {
  const first = await makeEmbeddingServer(t)
  const second = await makeEmbeddingServer(t)
  const { library, data } = await makeLibrary(t)
  await rm(join(library, 'demo.txt'))
  await writeFile(join(library, 'cats.txt'), CATS, 'utf8')
  const create = (url: string) => createApp({ dataDir: data, ctx: fakeContext(), semanticSearch: { endpoint: `${url}/v1/embeddings`, model: 'mock-embed', apiKeyEnv: '' } })
  const app = create(first.url)
  await app.api.configureLibrary({ path: library })
  await enable(app)
  const book = (await app.api.state()).books[0]
  await app.api.search({ bookId: book.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.ok(first.calls.flat().some(text => text.includes('猫在窗台')))
  await app.dispose()
  const next = create(second.url)
  await next.api.configureLibrary({ path: library })
  await enable(next)
  second.calls.length = 0
  const result = await next.api.search({ bookId: book.id, query: '猫在', scope: 'book', mode: 'semantic' })
  assert.equal(result.provider, 'semantic')
  assert.ok(second.calls.flat().some(text => text.includes('猫在窗台')), '同名模型切换 Provider 后应重建索引')
  await next.dispose()
})
test('legacy_semantic_index_without_fingerprint_is_rejected', async t => {
  const dir = await tempDir(t)
  await mkdir(join(dir, 'embeddings'), { recursive: true })
  const legacy = { version: 1, model: 'mock-embed', contentKey: 'content1', dimensions: 1, truncated: false, createdAt: '2026-01-01T00:00:00.000Z', chunks: [{ chapterId: 'c1', offset: 0, length: 1, vector: [1] }] }
  const file = join(dir, 'embeddings', 'book1.json')
  await writeFile(file, JSON.stringify(legacy), 'utf8')
  assert.equal(await loadSemanticIndex(dir, BOOK, 'mock-embed', 'fp'), null)
  await writeFile(file, JSON.stringify({ ...legacy, configFingerprint: 'fp' }), 'utf8')
  assert.ok(await loadSemanticIndex(dir, BOOK, 'mock-embed', 'fp'))
  assert.equal(await loadSemanticIndex(dir, BOOK, 'mock-embed', 'other'), null)
})

function inFlightBuild(dir: string) {
  const started = deferred()
  const gate = deferred()
  const client = { model: 'mock-embed', async embed() { started.resolve(); await gate.promise; return [[1, 0]] } }
  const building = buildSemanticIndex({ dataDir: dir, book: BOOK, chapters: CHAPTERS, client, configFingerprint: 'fp' })
  return { started, gate, building }
}

test('in_flight_index_build_does_not_write_after_delete', async t => {
  const dir = await tempDir(t)
  const { started, gate, building } = inFlightBuild(dir)
  await started.promise
  await deleteSemanticIndex(dir, 'book1')
  gate.resolve()
  await building
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})
test('in_flight_index_build_does_not_write_after_clear', async t => {
  const dir = await tempDir(t)
  const { started, gate, building } = inFlightBuild(dir)
  await started.promise
  await clearSemanticIndexes(dir)
  gate.resolve()
  await building
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})
test('semantic_build_reindexes_when_provider_changes_with_same_model', async t => {
  const first = await makeEmbeddingServer(t)
  const second = await makeEmbeddingServer(t)
  const { app, data } = await makeApp(t, first.url)
  await enable(app)
  await app.router.handle('semanticBuildIndex', {})
  const built = await waitForBuild(app)
  assert.equal(built.indexBuild.indexed, 2)
  await app.router.handle('privacySetSemanticConfig', { endpoint: `${second.url}/v1/embeddings`, model: 'mock-embed', apiKeyEnv: '' })
  await enable(app)
  second.calls.length = 0
  await app.router.handle('semanticBuildIndex', {})
  const rebuilt = await waitForBuild(app)
  assert.equal(rebuilt.indexBuild.indexed, 2)
  assert.equal(rebuilt.indexBuild.skipped, 0)
  assert.ok(second.calls.flat().some(text => text.includes('今天天气很好')))
  const books = (await app.api.state()).books
  assert.ok(books.every(book => existsSync(join(data, 'embeddings', `${book.id}.json`))))
})
test('clear_race_blocks_index_write', async t => {
  const dir = await tempDir(t)
  const gate = deferred()
  const blocker = enqueueWrite(`semantic-index:${dir}`, () => gate.promise)
  const clearing = clearSemanticIndexes(dir)
  const building = buildSemanticIndex({ dataDir: dir, book: BOOK, chapters: CHAPTERS, client: FAST_CLIENT, configFingerprint: 'fp' })
  gate.resolve()
  await Promise.all([blocker, clearing, building])
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})
test('delete_race_blocks_index_write', async t => {
  const dir = await tempDir(t)
  const gate = deferred()
  const blocker = enqueueWrite(`semantic-index:${dir}`, () => gate.promise)
  const deleting = deleteSemanticIndex(dir, 'book1')
  const building = buildSemanticIndex({ dataDir: dir, book: BOOK, chapters: CHAPTERS, client: FAST_CLIENT, configFingerprint: 'fp' })
  gate.resolve()
  await Promise.all([blocker, deleting, building])
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})
test('prune_cancels_in_flight_build', async t => {
  const dir = await tempDir(t)
  const { started, gate, building } = inFlightBuild(dir)
  await started.promise
  assert.equal(await pruneSemanticIndexes(dir, new Set<string>()), 0)
  gate.resolve()
  await building
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})
test('builder_does_not_count_skipped_write', async t => {
  const dir = await tempDir(t)
  const started = deferred()
  const gate = deferred()
  const builder = makeBuilder(dir, { client: async () => ({ model: 'mock-embed', async embed() { started.resolve(); await gate.promise; return [[1, 0]] } }) })
  await builder.start()
  await started.promise
  await clearSemanticIndexes(dir)
  gate.resolve()
  await builder.stop()
  const status = builder.status()
  assert.deepEqual([status.running, status.indexed, status.skipped, status.done], [false, 0, 1, 1])
  assert.equal(status.indexed + status.skipped + status.failed, status.done)
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})

async function buildDuringRemove(dir: string, remove: (hooks: SemanticIndexTestHooks) => Promise<unknown>): Promise<boolean> {
  let building!: Promise<unknown>
  let skipped = false
  await remove({ beforeRemove() {
    building = buildSemanticIndex({ dataDir: dir, book: BOOK, chapters: CHAPTERS, client: FAST_CLIENT, configFingerprint: 'fp', onPersistSkipped: () => { skipped = true } })
  } })
  await building
  return skipped
}

test('delete_race_during_remove_blocks_index_write', async t => {
  const dir = await tempDir(t)
  assert.equal(await buildDuringRemove(dir, hooks => deleteSemanticIndex(dir, 'book1', hooks)), true)
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})
test('clear_race_during_remove_blocks_index_write', async t => {
  const dir = await tempDir(t)
  assert.equal(await buildDuringRemove(dir, hooks => clearSemanticIndexes(dir, hooks)), true)
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})
test('prune_race_during_remove_blocks_index_write', async t => {
  const dir = await tempDir(t)
  await mkdir(join(dir, 'embeddings'), { recursive: true })
  await writeFile(join(dir, 'embeddings', 'bookx.json'), '{}', 'utf8')
  const builds: Promise<unknown>[] = []
  const skipped = [false, false]
  const removed = await pruneSemanticIndexes(dir, new Set(['keep']), { beforeRemove() {
    for (const [index, id] of ['bookx', 'booky'].entries()) {
      builds.push(buildSemanticIndex({
        dataDir: dir, chapters: CHAPTERS, client: FAST_CLIENT, configFingerprint: 'fp',
        book: { id, contentKey: `c${id}` } as any, onPersistSkipped: () => { skipped[index] = true },
      }))
    }
  } })
  assert.equal(removed, 1)
  await Promise.all(builds)
  assert.deepEqual(skipped, [true, true])
  assert.equal(existsSync(join(dir, 'embeddings', 'bookx.json')), false)
  assert.equal(existsSync(join(dir, 'embeddings', 'booky.json')), false)
})
test('semantic_build_start_is_single_flight', async () => {
  let clientCalls = 0
  const builder = makeBuilder('unused', {
    books: async () => [],
    ensureParsed: async () => { throw new Error('unused') },
    client: async () => { clientCalls += 1; return { model: 'mock-embed', embed: async () => [] } },
  })
  const [first, second] = await Promise.all([builder.start(), builder.start()])
  assert.deepEqual([clientCalls, first.running, second.running], [1, true, true])
})
test('builder_skips_books_removed_from_library_during_build', async t => {
  const dir = await tempDir(t)
  let books = ['a', 'b', 'c'].map(id => bookEntry(id, `c-${id}`))
  const parsed: string[] = []
  const entered = deferred()
  const hold = deferred()
  const builder = makeBuilder(dir, {
    books: async () => books,
    ensureParsed: async (book: any) => {
      parsed.push(book.id)
      if (book.id === 'c') {
        books = books.filter(item => item.id !== 'c')
        await pruneSemanticIndexes(dir, new Set(['a']))
      }
      return { chapters: CHAPTERS }
    },
    client: async () => ({ model: 'mock-embed', async embed() { entered.resolve(); await hold.promise; return [[1, 0]] } }),
  })
  await builder.start()
  await entered.promise
  books = books.filter(item => item.id !== 'b')
  await pruneSemanticIndexes(dir, new Set(['a', 'c']))
  hold.resolve()
  const status = await settle(builder)
  assert.deepEqual(parsed, ['a', 'c'])
  assert.deepEqual([status.indexed, status.skipped, status.failed, status.done], [1, 2, 0, 3])
  assert.equal(existsSync(join(dir, 'embeddings', 'a.json')), true)
  assert.equal(existsSync(join(dir, 'embeddings', 'b.json')), false)
  assert.equal(existsSync(join(dir, 'embeddings', 'c.json')), false)
})
test('remove_failures_still_invalidate_inflight_builds', async t => {
  const dir = await tempDir(t)
  await mkdir(join(dir, 'embeddings'), { recursive: true })
  await writeFile(join(dir, 'embeddings', 'bookx.json'), '{}', 'utf8')
  const operations: Array<(hooks: SemanticIndexTestHooks) => Promise<unknown>> = [
    hooks => deleteSemanticIndex(dir, 'book1', hooks),
    hooks => clearSemanticIndexes(dir, hooks),
    hooks => pruneSemanticIndexes(dir, new Set(['keep']), hooks),
  ]
  for (const remove of operations) {
    let building!: Promise<unknown>
    let skipped = false
    await assert.rejects(remove({ beforeRemove() {
      building = buildSemanticIndex({ dataDir: dir, book: BOOK, chapters: CHAPTERS, client: FAST_CLIENT, configFingerprint: 'fp', onPersistSkipped: () => { skipped = true } })
      throw new Error('EBUSY')
    } }), /EBUSY/)
    await building
    assert.deepEqual([skipped, existsSync(join(dir, 'embeddings', 'book1.json'))], [true, false])
  }
})
test('prune_scan_failures_still_invalidate_active_builds', async t => {
  for (const broken of [false, true]) {
    const dir = await tempDir(t)
    if (broken) await writeFile(join(dir, 'embeddings'), 'x', 'utf8')
    let building: Promise<unknown> | null = null
    let skipped = false
    const prune = pruneSemanticIndexes(dir, new Set(['other']), { beforeScan() {
      building = buildSemanticIndex({ dataDir: dir, book: BOOK, chapters: CHAPTERS, client: FAST_CLIENT, configFingerprint: 'fp', onPersistSkipped: () => { skipped = true } })
    } })
    if (broken) await assert.rejects(prune, (error: any) => error.code === 'ENOTDIR')
    else assert.equal(await prune, 0)
    await building
    assert.deepEqual([skipped, existsSync(join(dir, 'embeddings', 'book1.json'))], [true, false])
  }
})
test('builder_counts_failed_and_cancelled_books_once', async t => {
  const dir = await tempDir(t)
  const twoBooks = async () => [bookEntry('book1', 'c1'), bookEntry('book2', 'c2')]
  let calls = 0
  const failing = makeBuilder(dir, {
    books: twoBooks,
    client: async () => ({ model: 'mock-embed', async embed() { calls += 1; if (calls > 1) throw new EmbeddingError('429', true); return [[1, 0]] } }),
  })
  await failing.start()
  const failed = await settle(failing)
  assert.deepEqual([failed.total, failed.indexed, failed.failed, failed.done], [2, 1, 1, 2])
  assert.equal(failed.indexed + failed.skipped + failed.failed, failed.done)
  const cancelDir = await tempDir(t)
  const entered = deferred()
  const gate = deferred()
  const cancelling = makeBuilder(cancelDir, {
    books: twoBooks,
    client: async () => ({ model: 'mock-embed', async embed() { entered.resolve(); await gate.promise; return [[1, 0]] } }),
  })
  await cancelling.start()
  await entered.promise
  cancelling.cancel()
  gate.resolve()
  const cancelled = await settle(cancelling)
  assert.deepEqual([cancelled.total, cancelled.indexed, cancelled.done, cancelled.error], [2, 1, 1, 'cancelled'])
  assert.equal(cancelled.indexed + cancelled.skipped + cancelled.failed, cancelled.done)
})
