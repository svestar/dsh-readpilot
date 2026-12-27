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

test('translation_model_activates_cold_persisted_session', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-translation-cold-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const live = new Map<string, { id: string }>()
  live.set('session-live', { id: 'session-live' })
  let activations = 0
  let translateCalls = 0
  const translator = {
    async availableProviders() {
      return ['bing', 'google', 'llm']
    },
    resolve(request: any) {
      if (request.provider === 'llm' && !request.sessionId) {
        throw new Error('Model translation requires a durable Session')
      }
      return {
        ...request,
        provider: request.provider ?? 'bing',
        sourceLanguage: request.sourceLanguage ?? 'auto',
        targetLanguage: request.targetLanguage,
      }
    },
    async translate(spec: any) {
      translateCalls += 1
      if (spec.provider === 'llm' && !live.has(spec.sessionId)) {
        throw new Error('Uncached translation requires an active Session')
      }
      return `[${spec.provider}] ${spec.text}`
    },
  }
  const base = fakeContext({ translator })
  const ctx = {
    ...base,
    get(name: string) {
      if (name === 'sessions') return { get: (id: string) => live.get(id) }
      if (name === 'sessionController') {
        return {
          async resolveAgent(sessionId: string) {
            if (sessionId === 'session-busy') {
              return { error: { message: 'session/writer-held' } }
            }
            activations += 1
            live.set(sessionId, { id: sessionId })
            return { agent: { id: sessionId } }
          },
        }
      }
      return base.get(name)
    },
  }
  const api = createReaderApi({ ctx, dataDir: data })

  const liveResult = await api.translate({
    text: 'Live model text',
    targetLanguage: 'zh-CN',
    provider: 'llm',
    sessionId: 'session-live',
  })
  assert.equal(liveResult.text, '[llm] Live model text')
  assert.equal(activations, 0, '活会话不应重复激活')

  const coldResult = await api.translate({
    text: 'Cold model text',
    targetLanguage: 'zh-CN',
    provider: 'llm',
    sessionId: 'session-cold',
  })
  assert.deepEqual(coldResult, {
    text: '[llm] Cold model text',
    provider: 'llm',
    targetLanguage: 'zh-CN',
    cached: false,
  })
  assert.equal(activations, 1)

  const cached = await api.translate({
    text: 'Cold model text',
    targetLanguage: 'zh-CN',
    provider: 'llm',
    sessionId: 'session-cold',
  })
  assert.equal(cached.cached, true)
  assert.equal(activations, 1, '插件缓存命中不应再次激活会话')

  await assert.rejects(
    () => api.translate({
      text: 'Activation failure',
      targetLanguage: 'zh-CN',
      provider: 'llm',
      sessionId: 'session-busy',
    }),
    (error: any) => error.code === 'translation-failed' && /session\/writer-held/.test(error.message),
  )
  assert.equal(translateCalls, 2, '会话激活失败时不得继续调用模型翻译')
})
