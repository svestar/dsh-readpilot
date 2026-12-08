import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createApp } from '../src/host/app.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'
import { makeEmbeddingServer } from './support/embedding-server.ts'

async function setup(t: any, withProvider = true, translationEntries = 0) {
  const { library, data } = await makeLibrary(t)
  if (translationEntries > 0) await seedTranslationCache(data, translationEntries)
  const server = withProvider ? await makeEmbeddingServer(t) : null
  const app = createApp({
    dataDir: data,
    ctx: fakeContext(),
    ...(server
      ? { semanticSearch: { endpoint: `${server.url}/v1/embeddings`, model: 'mock-embed', apiKeyEnv: '' } }
      : {}),
  })
  await app.api.configureLibrary({ path: library })
  return { app, data, library, server }
}

async function seedTranslationCache(dataDir: string, entries: number): Promise<void> {
  await mkdir(dataDir, { recursive: true })
  const record: Record<string, unknown> = {}
  for (let index = 0; index < entries; index += 1) {
    record[`key-${index}`] = {
      text: `译文 ${index}`,
      provider: 'bing',
      targetLanguage: 'zh-CN',
      sourceLanguage: 'en',
      createdAt: index,
    }
  }
  await writeFile(join(dataDir, 'translations.json'), JSON.stringify({ version: 1, entries: record }), 'utf8')
}

async function enableSemantic(app: any): Promise<void> {
  await app.router.handle('privacyConsent', { capability: 'semantic-search', granted: true })
  await app.router.handle('privacySetSemantic', { enabled: true })
  const state = await app.api.state()
  await app.api.search({ bookId: state.books[0].id, query: '测试', scope: 'book', mode: 'semantic' })
}

test('privacy_state_lists_capabilities_and_caches', async t => {
  const { app, server } = await setup(t, true, 2)
  await enableSemantic(app)
  const state: any = await app.router.handle('privacyState', {})
  const cap = (id: string) => state.capabilities.find((item: any) => item.id === id)
  assert.deepEqual(state.capabilities.map((item: any) => item.id), ['translation', 'semantic-search', 'ocr'])
  assert.equal(cap('translation').available, true)
  assert.match(cap('translation').provider, /Bing/)
  assert.equal(cap('translation').scope, 'selected-or-visible-text')
  assert.equal(cap('semantic-search').available, true)
  assert.equal(cap('semantic-search').scope, 'requested-chapter-text')
  assert.equal(cap('semantic-search').local, true)
  assert.equal(cap('ocr').available, false)
  assert.equal(state.semantic.configured, true)
  assert.equal(state.semantic.endpoint, server!.url)
  assert.equal(state.semantic.model, 'mock-embed')
  assert.equal(state.semantic.enabled, true)
  assert.equal(state.caches.translationEntries, 2)
  assert.equal(state.caches.semanticBooks, 1)
  assert.ok(state.caches.semanticBytes > 0)
})

test('privacy_clear_removes_translation_and_semantic_caches', async t => {
  const { app } = await setup(t, true, 3)
  await enableSemantic(app)
  const cleared: any = await app.router.handle('privacyClear', { target: 'all' })
  assert.deepEqual(cleared, { translationEntries: 3, semanticBooks: 1 })
  const state: any = await app.router.handle('privacyState', {})
  assert.equal(state.caches.translationEntries, 0)
  assert.equal(state.caches.semanticBooks, 0)
  assert.equal(state.caches.semanticBytes, 0)
})

test('privacy_stats_ignore_indexes_for_removed_books', async t => {
  const { app, data } = await setup(t)
  await enableSemantic(app)
  await writeFile(join(data, 'embeddings', 'ghost.json'), '{}', 'utf8')
  const state: any = await app.router.handle('privacyState', {})
  assert.equal(state.caches.semanticBooks, 1)
  const cleared: any = await app.router.handle('privacyClear', { target: 'semantic' })
  assert.equal(cleared.semanticBooks, 1)
  const after: any = await app.router.handle('privacyState', {})
  assert.equal(after.caches.semanticBooks, 0)
})

test('privacy_clear_rejects_unknown_target', async t => {
  const { app } = await setup(t)
  await assert.rejects(
    () => app.router.handle('privacyClear', { target: 'everything' }),
    (error: any) => error.code === 'privacy-invalid-target',
  )
})

test('privacy_state_reports_unconfigured_semantic_search', async t => {
  const { app } = await setup(t, false)
  const state: any = await app.router.handle('privacyState', {})
  const semantic = state.capabilities.find((item: any) => item.id === 'semantic-search')
  assert.equal(semantic.available, false)
  assert.equal(semantic.provider, '')
  assert.equal(semantic.consentedAt, null)
  assert.equal(state.semantic.configured, false)
  assert.equal(state.semantic.endpoint, '')
  assert.equal(state.semantic.enabled, false)
})

test('privacy_state_reports_missing_model_as_unconfigured', async t => {
  const { library, data } = await makeLibrary(t)
  const server = await makeEmbeddingServer(t)
  const app = createApp({
    dataDir: data,
    ctx: fakeContext(),
    semanticSearch: { endpoint: `${server.url}/v1/embeddings`, model: '', apiKeyEnv: '' },
  })
  await app.api.configureLibrary({ path: library })
  const state: any = await app.router.handle('privacyState', {})
  const semantic = state.capabilities.find((item: any) => item.id === 'semantic-search')
  assert.equal(state.semantic.configured, false)
  assert.equal(semantic.available, false)
  await assert.rejects(
    () => app.router.handle('privacyConsent', { capability: 'semantic-search', granted: true }),
    (error: any) => error.code === 'semantic-search-unconfigured',
  )
})
