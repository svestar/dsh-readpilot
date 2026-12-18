import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/host/app.ts'
import { createSemanticIndexBuilder } from '../src/host/modules/search/index-build.ts'
import {
  buildSemanticIndex,
  clearSemanticIndexes,
  deleteSemanticIndex,
  loadSemanticIndex,
  pruneSemanticIndexes,
  type SemanticIndexTestHooks,
} from '../src/host/modules/search/index-store.ts'
import { enqueueWrite } from '../src/host/lib/write-queue.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'
import { makeEmbeddingServer } from './support/embedding-server.ts'

const CATS = '第一章 猫\n\n猫在窗台晒太阳，猫很安静。\n\n第二章 天气\n\n今天天气很好。'
const WEATHER = '第一章 天气\n\n今天天气很好，适合出门。\n\n第二章 历史\n\n历史很长。'
const BOOK = { id: 'book1', contentKey: 'content1' } as any
const CHAPTERS = [{ id: 'c1', title: 'C', blocks: [{ type: 'p', text: '猫在窗台' }], chars: 4 }] as any

async function makeApp(t: any, serverUrl: string) {
  const { library, data } = await makeLibrary(t)
  await rm(join(library, 'demo.txt'))
  await writeFile(join(library, 'cats.txt'), CATS, 'utf8')
  await writeFile(join(library, 'weather.txt'), WEATHER, 'utf8')
  const app = createApp({ dataDir: data, ctx: fakeContext() })
  await app.api.configureLibrary({ path: library })
  await app.router.handle('privacySetSemanticConfig', {
    endpoint: `${serverUrl}/v1/embeddings`,
    model: 'mock-embed',
    apiKeyEnv: '',
  })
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
  const server = await makeEmbeddingServer(t)
  const { app } = await makeApp(t, server.url)
  await assert.rejects(
    () => app.router.handle('privacySetSemanticConfig', { endpoint: 'ftp://example.com/x', model: 'm', apiKeyEnv: '' }),
    (error: any) => error.code === 'semantic-search-invalid-endpoint',
  )
})

test('semantic_build_requires_enabled_search', async t => {
  const server = await makeEmbeddingServer(t)
  const { app } = await makeApp(t, server.url)
  await assert.rejects(
    () => app.router.handle('semanticBuildIndex', {}),
    (error: any) => error.code === 'semantic-disabled',
  )
})

test('semantic_build_indexes_library_and_reports_progress', async t => {
  const server = await makeEmbeddingServer(t)
  const { app, data } = await makeApp(t, server.url)
  await enable(app)
  await app.router.handle('semanticBuildIndex', {})
  const state = await waitForBuild(app)
  assert.equal(state.indexBuild.indexed, 2)
  assert.equal(state.indexBuild.skipped, 0)
  assert.equal(state.indexBuild.failed, 0)
  assert.equal(state.indexBuild.done, 2)
  assert.equal(state.indexBuild.total, 2)
  assert.equal(state.caches.semanticBooks, 2)
  const books = (await app.api.state()).books
  for (const book of books) {
    assert.ok(existsSync(join(data, 'embeddings', `${book.id}.json`)))
  }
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
  const create = (url: string) => createApp({
    dataDir: data,
    ctx: fakeContext(),
    semanticSearch: { endpoint: `${url}/v1/embeddings`, model: 'mock-embed', apiKeyEnv: '' },
  })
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
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, 'embeddings'), { recursive: true })
  const book = { id: 'book1', contentKey: 'content1' } as any
  const legacy = {
    version: 1,
    model: 'mock-embed',
    contentKey: 'content1',
    dimensions: 1,
    truncated: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    chunks: [{ chapterId: 'c1', offset: 0, length: 1, vector: [1] }],
  }
  const file = join(dir, 'embeddings', 'book1.json')
  await writeFile(file, JSON.stringify(legacy), 'utf8')
  assert.equal(await loadSemanticIndex(dir, book, 'mock-embed', 'fp'), null)
  await writeFile(file, JSON.stringify({ ...legacy, configFingerprint: 'fp' }), 'utf8')
  assert.ok(await loadSemanticIndex(dir, book, 'mock-embed', 'fp'))
  assert.equal(await loadSemanticIndex(dir, book, 'mock-embed', 'other'), null)
})

test('in_flight_index_build_does_not_write_after_delete', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  let started!: () => void
  const start = new Promise<void>(resolve => { started = resolve })
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const book = { id: 'book1', contentKey: 'content1' } as any
  const chapters = [{ id: 'c1', title: 'C', blocks: [{ type: 'p', text: '猫在窗台' }], chars: 4 }] as any
  const client = { model: 'mock-embed', async embed() { started(); await gate; return [[1, 0]] } }
  const building = buildSemanticIndex({ dataDir: dir, book, chapters, client, configFingerprint: 'fp' })
  await start
  await deleteSemanticIndex(dir, 'book1')
  release()
  await building
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})

test('in_flight_index_build_does_not_write_after_clear', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  let started!: () => void
  const start = new Promise<void>(resolve => { started = resolve })
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const book = { id: 'book1', contentKey: 'content1' } as any
  const chapters = [{ id: 'c1', title: 'C', blocks: [{ type: 'p', text: '猫在窗台' }], chars: 4 }] as any
  const client = { model: 'mock-embed', async embed() { started(); await gate; return [[1, 0]] } }
  const building = buildSemanticIndex({ dataDir: dir, book, chapters, client, configFingerprint: 'fp' })
  await start
  await clearSemanticIndexes(dir)
  release()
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
  await app.router.handle('privacySetSemanticConfig', {
    endpoint: `${second.url}/v1/embeddings`,
    model: 'mock-embed',
    apiKeyEnv: '',
  })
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
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const blocker = enqueueWrite(`semantic-index:${dir}`, () => gate)
  const clearing = clearSemanticIndexes(dir)
  const client = { model: 'mock-embed', async embed() { return [[1, 0]] } }
  const building = buildSemanticIndex({ dataDir: dir, book: BOOK, chapters: CHAPTERS, client, configFingerprint: 'fp' })
  release()
  await Promise.all([blocker, clearing, building])
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})

test('delete_race_blocks_index_write', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const blocker = enqueueWrite(`semantic-index:${dir}`, () => gate)
  const deleting = deleteSemanticIndex(dir, 'book1')
  const client = { model: 'mock-embed', async embed() { return [[1, 0]] } }
  const building = buildSemanticIndex({ dataDir: dir, book: BOOK, chapters: CHAPTERS, client, configFingerprint: 'fp' })
  release()
  await Promise.all([blocker, deleting, building])
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})

test('prune_cancels_in_flight_build', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  let started!: () => void
  const start = new Promise<void>(resolve => { started = resolve })
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const client = { model: 'mock-embed', async embed() { started(); await gate; return [[1, 0]] } }
  const building = buildSemanticIndex({ dataDir: dir, book: BOOK, chapters: CHAPTERS, client, configFingerprint: 'fp' })
  await start
  const removed = await pruneSemanticIndexes(dir, new Set<string>())
  assert.equal(removed, 0)
  release()
  await building
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})

test('builder_does_not_count_skipped_write', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  let started!: () => void
  const start = new Promise<void>(resolve => { started = resolve })
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const client = { model: 'mock-embed', async embed() { started(); await gate; return [[1, 0]] } }
  const builder = createSemanticIndexBuilder({
    dataDir: dir,
    books: async () => [{ ...BOOK, supported: true }],
    ensureParsed: async () => ({ chapters: CHAPTERS }) as any,
    client: async () => client,
    settings: {
      read: async () => ({
        enabled: true,
        consentedAt: '2026-12-14T00:00:00.000Z',
        consentedConfigKey: 'mock-key',
        config: null,
      }),
    },
  })
  await builder.start()
  await start
  await clearSemanticIndexes(dir)
  release()
  await builder.stop()
  const status = builder.status()
  assert.equal(status.running, false)
  assert.equal(status.indexed, 0)
  assert.equal(status.skipped, 1)
  assert.equal(status.done, 1)
  assert.equal(status.indexed + status.skipped + status.failed, status.done)
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})

const FAST_CLIENT = { model: 'mock-embed', async embed() { return [[1, 0]] } }

async function buildDuringRemove(dir: string, remove: (hooks: SemanticIndexTestHooks) => Promise<unknown>): Promise<boolean> {
  let building!: Promise<unknown>
  let skipped = false
  await remove({
    beforeRemove() {
      building = buildSemanticIndex({ dataDir: dir, book: BOOK, chapters: CHAPTERS, client: FAST_CLIENT, configFingerprint: 'fp', onPersistSkipped: () => { skipped = true } })
    },
  })
  await building
  return skipped
}

test('delete_race_during_remove_blocks_index_write', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  assert.equal(await buildDuringRemove(dir, hooks => deleteSemanticIndex(dir, 'book1', hooks)), true)
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})

test('clear_race_during_remove_blocks_index_write', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  assert.equal(await buildDuringRemove(dir, hooks => clearSemanticIndexes(dir, hooks)), true)
  assert.equal(existsSync(join(dir, 'embeddings', 'book1.json')), false)
})

test('prune_race_during_remove_blocks_index_write', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, 'embeddings'), { recursive: true })
  await writeFile(join(dir, 'embeddings', 'bookx.json'), '{}', 'utf8')
  let buildX!: Promise<unknown>
  let buildY!: Promise<unknown>
  let skippedX = false
  let skippedY = false
  const client = FAST_CLIENT
  const base = { dataDir: dir, chapters: CHAPTERS, client, configFingerprint: 'fp' }
  const removed = await pruneSemanticIndexes(dir, new Set(['keep']), {
    beforeRemove() {
      buildX = buildSemanticIndex({
        ...base,
        book: { id: 'bookx', contentKey: 'cx' } as any,
        onPersistSkipped: () => { skippedX = true },
      })
      buildY = buildSemanticIndex({
        ...base,
        book: { id: 'booky', contentKey: 'cy' } as any,
        onPersistSkipped: () => { skippedY = true },
      })
    },
  })
  assert.equal(removed, 1)
  await Promise.all([buildX, buildY])
  assert.equal(skippedX, true)
  assert.equal(skippedY, true)
  assert.equal(existsSync(join(dir, 'embeddings', 'bookx.json')), false)
  assert.equal(existsSync(join(dir, 'embeddings', 'booky.json')), false)
})

test('semantic_build_start_is_single_flight', async () => {
  let clientCalls = 0
  const builder = createSemanticIndexBuilder({
    dataDir: 'unused',
    books: async () => [],
    ensureParsed: async () => { throw new Error('unused') },
    client: async () => {
      clientCalls += 1
      return { model: 'mock-embed', embed: async () => [] }
    },
    settings: {
      read: async () => ({
        enabled: true,
        consentedAt: '2026-12-14T00:00:00.000Z',
        consentedConfigKey: 'mock-key',
        config: null,
      }),
    },
  })
  const [first, second] = await Promise.all([builder.start(), builder.start()])
  assert.equal(clientCalls, 1)
  assert.equal(first.running, true)
  assert.equal(second.running, true)
})
