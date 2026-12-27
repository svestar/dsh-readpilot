import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { createTranslationCache } from '../src/host/modules/translation/store.ts'
import { tailTranslationBlocksOf, translationBlocksOf } from '../src/client/modules/translation/blocks.ts'
import { saveTranslationNotice, translationConsentStep } from '../src/client/lib/translation-preferences.ts'
import { useReaderTranslation } from '../src/client/modules/translation/use-reader-translation.ts'
import { TranslationControl } from '../src/client/modules/translation/TranslationControl.ts'
import { ConfirmDialog } from '../src/client/modules/common/ConfirmDialog.ts'
import { bindSearchRuntime, bindViewRuntime, collectNodes } from './support/search-runtime.ts'
import { forgetTranslationEnabled, rememberTranslationEnabled, translationEnabledForBook } from '../src/client/modules/translation/session-state.ts'
import { fakeContext } from './support/api-helpers.ts'

function translatorFixture() {
  const calls: any[] = []
  const requests: any[] = []
  return {
    calls,
    requests,
    translator: {
      async availableProviders() {
        return ['bing', 'google', 'llm']
      },
      resolve(request: any) {
        requests.push(request)
        if (request.text === 'too long') throw new Error('request too long')
        if (request.provider === 'llm' && request.sessionId === undefined) {
          throw new Error('Model translation requires a durable Session')
        }
        return {
          ...request,
          provider: request.provider ?? 'google',
          sourceLanguage: request.sourceLanguage ?? 'en',
          targetLanguage: request.targetLanguage,
        }
      },
      async translate(spec: any) {
        calls.push(spec)
        return `[${spec.provider}] ${spec.text}`
      },
    },
  }
}

async function setup(t: any) {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-translation-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const fixture = translatorFixture()
  const api = createReaderApi({ ctx: fakeContext({ translator: fixture.translator }), dataDir: data })
  return { api, calls: fixture.calls, requests: fixture.requests }
}

test('translation_consent_steps', () => {
  assert.equal(translationConsentStep(false, false), 'notice')
  assert.equal(translationConsentStep(true, false), 'translate')
  assert.equal(translationConsentStep(false, true), 'disable')
  assert.equal(translationConsentStep(true, true), 'disable')
})

test('translation_consent_dialog_requires_explicit_agreement', () => {
  bindViewRuntime()
  const view = TranslationControl({
    t: (key: string) => key,
    state: {
      enabled: false,
      pending: false,
      noticeOpen: true,
      toggleEnabled() {},
      confirmNotice() {},
      dismissNotice() {},
    } as any,
  })
  const dialog = collectNodes(view).find(node => node.type === ConfirmDialog)
  assert.equal(dialog?.props.message, 'translationNotice')
  assert.equal(dialog?.props.title, 'translationConsentTitle', '同意弹窗不用通用确认标题')
  assert.equal(dialog?.props.confirmLabel, 'translationConsentAgree', '确认动作必须写明是同意')
})

test('translation_revoke_consent_clears_record_and_disables', () => {
  const store = new Map<string, string>([['dsh-readpilot.translation-notice', 'acknowledged']])
  const host = globalThis as any
  const previous = host.window
  host.window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value) },
    },
  }
  try {
    const runtime = bindSearchRuntime()
    const options = {
      call: async () => ({ available: false, providers: [] }),
      t: (key: string) => key,
      screen: { kind: 'book', detail: { book: { id: 'revoke-book' } }, content: { chapterId: 'c1' } },
      selection: null,
      activeSessionId: null,
    } as any
    const state = runtime.render(() => useReaderTranslation(options))
    assert.equal(state.consented, true)
    state.setEnabled(true)
    assert.equal(runtime.render(() => useReaderTranslation(options)).enabled, true)
    state.revokeConsent()
    const after = runtime.render(() => useReaderTranslation(options))
    assert.equal(after.consented, false)
    assert.equal(after.enabled, false, '撤销同意后立即停止外发')
    assert.equal(store.get('dsh-readpilot.translation-notice'), '')
  } finally {
    if (previous === undefined) delete host.window
    else host.window = previous
    forgetTranslationEnabled('revoke-book')
  }
})

test('translation_consent_changes_reach_other_mounted_views', () => {
  const store = new Map<string, string>([['dsh-readpilot.translation-notice', 'acknowledged']])
  const host = globalThis as any
  const previous = host.window
  host.window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value) },
    },
  }
  try {
    const runtime = bindSearchRuntime()
    const options = {
      call: async () => ({ available: false, providers: [] }),
      t: (key: string) => key,
      screen: { kind: 'book', detail: { book: { id: 'shared-consent-book' } }, content: { chapterId: 'c1' } },
      selection: null,
      activeSessionId: null,
    } as any
    const state = runtime.render(() => useReaderTranslation(options))
    state.setEnabled(true)
    assert.equal(runtime.render(() => useReaderTranslation(options)).enabled, true)
    saveTranslationNotice(false)
    runtime.render(() => useReaderTranslation(options))
    const after = runtime.render(() => useReaderTranslation(options))
    assert.equal(after.consented, false)
    assert.equal(after.enabled, false, '另一实例撤销同意后立即关闭双语')
  } finally {
    if (previous === undefined) delete host.window
    else host.window = previous
    forgetTranslationEnabled('shared-consent-book')
  }
})

test('translation_providers_and_cache', async t => {
  const { api, calls, requests } = await setup(t)
  const providers = await api.translationProviders()
  assert.equal(providers.available, true)
  assert.deepEqual(providers.providers.map((provider: any) => provider.id), ['bing', 'google', 'llm'])
  assert.equal(providers.providers.find((provider: any) => provider.id === 'llm')?.paid, true)

  const first = await api.translate({ text: 'Hello', targetLanguage: 'zh-CN', sessionId: 'session-1' })
  assert.deepEqual(first, { text: '[google] Hello', provider: 'google', targetLanguage: 'zh-CN', cached: false })
  assert.equal(requests[0].sessionId, undefined)
  const second = await api.translate({ text: 'Hello', targetLanguage: 'zh-CN' })
  assert.equal(second.cached, true)
  assert.equal(second.text, first.text)
  assert.equal(calls.length, 1)

  const bing = await api.translate({ text: 'Hello', targetLanguage: 'zh-CN', provider: 'bing' })
  assert.equal(bing.provider, 'bing')
  assert.equal(bing.cached, false)
  assert.equal(calls.length, 2)

  const model = await api.translate({
    text: 'Model text',
    targetLanguage: 'zh-CN',
    provider: 'llm',
    sessionId: 'session-1',
  })
  assert.equal(model.provider, 'llm')
  assert.equal(requests.at(-1)?.sessionId, 'session-1')

  await assert.rejects(
    () => api.translate({ text: 'Model text', targetLanguage: 'zh-CN', provider: 'llm' }),
    (error: any) => error.code === 'translation-invalid',
  )
  assert.equal(calls.length, 3, '模型翻译缺少会话时不得发起请求')
})

test('translation_batch_isolates_failures', async t => {
  const { api } = await setup(t)
  const result = await api.translateBatch({
    targetLanguage: 'zh-CN',
    items: [
      { id: 'a', text: 'Hello' },
      { id: 'b', text: 'too long' },
      { id: 'c', text: 'World' },
    ],
  })
  assert.equal(result.items.length, 3)
  const byId = new Map(result.items.map((item: any) => [item.id, item]))
  assert.equal(byId.get('a')?.text, '[google] Hello')
  assert.match(byId.get('b')?.error ?? '', /too long/)
  assert.equal(byId.get('c')?.text, '[google] World')
})

test('translation_cancel_aborts_active_provider_requests', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-translation-cancel-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  let startedResolve!: () => void
  const started = new Promise<void>(resolve => { startedResolve = resolve })
  const translator = {
    async availableProviders() { return ['google'] },
    resolve(request: any) {
      return { ...request, provider: request.provider ?? 'google', sourceLanguage: 'en', targetLanguage: request.targetLanguage }
    },
    async translate(_spec: any, signal?: AbortSignal) {
      startedResolve()
      return await new Promise<string>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      })
    },
  }
  const api = createReaderApi({ ctx: fakeContext({ translator }), dataDir: data })
  const pending = api.translate({ text: 'Hello', targetLanguage: 'zh-CN', provider: 'google' })
  await started
  const cancelled = await api.translationCancel()
  assert.equal(cancelled.cancelled, 1)
  await assert.rejects(pending, (error: any) => error.code === 'translation-cancelled')
})

test('translation_cache_clears', async t => {
  const { api, calls } = await setup(t)
  await api.translate({ text: 'Hello', targetLanguage: 'zh-CN' })
  await api.translationCacheClear()
  await api.translate({ text: 'Hello', targetLanguage: 'zh-CN' })
  assert.equal(calls.length, 2)
})

test('translation_cache_clear_wins_over_concurrent_set', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-translation-cache-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const cache = createTranslationCache(data)
  const base = { provider: 'google', sourceLanguage: 'en', targetLanguage: 'zh-CN' }
  await cache.set({ ...base, sourceText: 'Hello', text: '你好' })
  const [cleared] = await Promise.all([
    cache.clear(),
    cache.set({ ...base, sourceText: 'World', text: '世界' }),
  ])
  assert.equal(cleared, 1)
  assert.equal(await cache.get({ ...base, text: 'Hello' }), undefined)
  assert.equal((await cache.get({ ...base, text: 'World' }))?.text, '世界')
  const file = JSON.parse(await readFile(join(data, 'translations.json'), 'utf8'))
  assert.equal(file.version, 1)
  assert.equal(Object.keys(file.entries).length, 1, '旧 set 不能把已清空的条目写回')
})

test('translation_cache_set_discards_stale_epoch', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-translation-cache-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const cache = createTranslationCache(data)
  const base = { provider: 'google', sourceLanguage: 'en', targetLanguage: 'zh-CN' }
  const epoch = cache.epoch()
  await cache.clear()
  await cache.set({ ...base, sourceText: 'Hello', text: '你好' }, epoch)
  assert.equal(await cache.get({ ...base, text: 'Hello' }), undefined)
  await cache.set({ ...base, sourceText: 'Hello', text: '你好' }, cache.epoch())
  assert.equal((await cache.get({ ...base, text: 'Hello' }))?.text, '你好')
})

test('translation_cache_clear_discards_in_flight_translation', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-translation-inflight-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  let startedResolve!: () => void
  const started = new Promise<void>(resolve => { startedResolve = resolve })
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const calls: any[] = []
  const translator = {
    async availableProviders() { return ['google'] },
    resolve(request: any) {
      return { ...request, provider: request.provider ?? 'google', sourceLanguage: 'en', targetLanguage: request.targetLanguage }
    },
    async translate(spec: any) {
      calls.push(spec)
      startedResolve()
      await gate
      return `[google] ${spec.text}`
    },
  }
  const api = createReaderApi({ ctx: fakeContext({ translator }), dataDir: data })
  const pending = api.translate({ text: 'Hello', targetLanguage: 'zh-CN', provider: 'google' })
  await started
  await api.translationCacheClear()
  release()
  const result = await pending
  assert.equal(result.text, '[google] Hello')
  const file = JSON.parse(await readFile(join(data, 'translations.json'), 'utf8'))
  assert.equal(Object.keys(file.entries).length, 0)
  await api.translate({ text: 'Hello', targetLanguage: 'zh-CN', provider: 'google' })
  assert.equal(calls.length, 2)
})

test('translation_blocks_skip_images_and_code', () => {
  const blocks = translationBlocksOf({
    chapterId: 'c1',
    title: 'Chapter',
    locator: 'c1:0',
    blocks: [
      { type: 'p', text: 'Hello' },
      { type: 'image', text: '' },
      { type: 'code', text: 'const a = 1' },
      { type: 'h', text: 'Title' },
      { type: 'table', text: '', rows: [['A', 'B']] },
    ],
  } as any)
  assert.deepEqual(blocks.map(block => block.index), [0, 3, 4])
  assert.equal(blocks[2].text, 'A | B')
})

test('translation_tail_prefetch_keeps_last_blocks', () => {
  const content = {
    chapterId: 'c1',
    title: 'Chapter',
    locator: 'c1:0',
    blocks: [
      { type: 'p', text: 'one' },
      { type: 'p', text: 'two' },
      { type: 'p', text: 'three' },
      { type: 'p', text: 'four' },
    ],
  } as any
  assert.deepEqual(tailTranslationBlocksOf(content, 2).map(block => block.index), [2, 3])
  assert.deepEqual(tailTranslationBlocksOf(content, 0), [])
  assert.deepEqual(
    tailTranslationBlocksOf({ ...content, blocks: [content.blocks[0]] }, 12).map(block => block.index),
    [0],
  )
})

test('translation_tail_prefetch_scans_past_batch_limit', () => {
  const content = {
    chapterId: 'c1',
    title: 'Chapter',
    locator: 'c1:0',
    blocks: Array.from({ length: 120 }, (_, index) => ({ type: 'p', text: `paragraph ${index}` })),
  } as any
  assert.deepEqual(tailTranslationBlocksOf(content, 2).map(block => block.index), [118, 119])
  assert.equal(translationBlocksOf(content).length, 120)
})

test('translation_falls_back_without_host_translator', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-translation-fallback-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const originalFetch = globalThis.fetch
  const calls: any[] = []
  globalThis.fetch = (async (url: any, init: any) => {
    calls.push({ url: String(url), init })
    return new Response(JSON.stringify([{ translations: [{ text: '你好' }] }]), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as any
  t.after(() => { globalThis.fetch = originalFetch })

  const providers = await api.translationProviders()
  assert.equal(providers.available, true)
  assert.deepEqual(providers.providers.map((provider: any) => provider.id), ['bing', 'google'])

  const result = await api.translate({ text: 'Hello', targetLanguage: 'zh-CN' })
  assert.equal(result.text, '你好')
  assert.equal(result.provider, 'bing')
  assert.match(calls[0].url, /edge\.microsoft\.com/)
  assert.match(String(calls[0].init.body), /Hello/)
})

test('translation_enabled_is_remembered_per_book', () => {
  const bookA = 'test-session-state-a'
  const bookB = 'test-session-state-b'
  forgetTranslationEnabled(bookA)
  forgetTranslationEnabled(bookB)
  assert.equal(translationEnabledForBook(bookA), false)
  rememberTranslationEnabled(bookA, true)
  assert.equal(translationEnabledForBook(bookA), true)
  assert.equal(translationEnabledForBook(bookB), false)
  rememberTranslationEnabled(bookA, false)
  assert.equal(translationEnabledForBook(bookA), false)
  rememberTranslationEnabled(bookB, true)
  forgetTranslationEnabled(bookB)
  assert.equal(translationEnabledForBook(bookB), false)
  assert.equal(translationEnabledForBook(null), false)
  rememberTranslationEnabled(null, true)
  assert.equal(translationEnabledForBook(null), false)
})
