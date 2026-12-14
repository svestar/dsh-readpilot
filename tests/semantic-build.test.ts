import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createApp } from '../src/host/app.ts'
import { createSemanticIndexBuilder } from '../src/host/modules/search/index-build.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'
import { makeEmbeddingServer } from './support/embedding-server.ts'

const CATS = '第一章 猫\n\n猫在窗台晒太阳，猫很安静。\n\n第二章 天气\n\n今天天气很好。'
const WEATHER = '第一章 天气\n\n今天天气很好，适合出门。\n\n第二章 历史\n\n历史很长。'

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
