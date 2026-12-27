import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { fakeContext } from './support/api-helpers.ts'
import { normalizeTranslationProvider } from '../src/client/lib/translation-preferences.ts'

function bingResponse() {
  return new Response(JSON.stringify([{ translations: [{ text: '你好' }] }]), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

/** 未挂载 translator 时未知 provider 直接失败，不回退 Bing 也不写缓存。 */
test('translation_rejects_unknown_provider', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-translation-provider-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const originalFetch = globalThis.fetch
  const calls: string[] = []
  globalThis.fetch = (async (url: any) => {
    calls.push(String(url))
    return bingResponse()
  }) as any
  t.after(() => { globalThis.fetch = originalFetch })

  await assert.rejects(
    () => api.translate({ text: 'Hello', targetLanguage: 'zh-CN', provider: 'deepl' }),
    (error: any) => error.code === 'translation-unavailable' && /deepl/.test(error.message),
  )
  assert.deepEqual(calls, [], '未知 provider 不得发起任何请求')

  const batch = await api.translateBatch({
    targetLanguage: 'zh-CN',
    provider: 'deepl',
    items: [{ id: 'a', text: 'Hello' }],
  })
  assert.match(batch.items[0].error ?? '', /deepl/)
  assert.deepEqual(calls, [], '批量中的未知 provider 同样不发起请求')

  const bing = await api.translate({ text: 'Hello', targetLanguage: 'zh-CN', provider: 'bing' })
  assert.equal(bing.provider, 'bing')
  assert.equal(bing.text, '你好')
  assert.equal(bing.cached, false)
  assert.equal(calls.length, 1)
  assert.match(calls[0], /edge\.microsoft\.com/)

  const cached = await api.translate({ text: 'Hello', targetLanguage: 'zh-CN', provider: 'bing' })
  assert.equal(cached.cached, true)
  assert.equal(calls.length, 1)
})

test('translation_provider_preference_migrates_legacy_sources', () => {
  assert.equal(normalizeTranslationProvider('deepseek-account'), 'llm')
  assert.equal(normalizeTranslationProvider('deepseek-official'), 'llm')
  assert.equal(normalizeTranslationProvider('llm'), 'llm')
  assert.equal(normalizeTranslationProvider('google'), 'google')
  assert.equal(normalizeTranslationProvider('auto'), 'bing')
  assert.equal(normalizeTranslationProvider(''), 'bing')
  assert.equal(normalizeTranslationProvider(null), 'bing')
})
