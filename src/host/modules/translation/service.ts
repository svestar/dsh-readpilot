import type {
  TranslationBatchRequestItem,
  TranslationBatchResult,
  TranslationBatchResultItem,
  TranslationProviderInfo,
  TranslationProviderList,
  TranslationResult,
} from '../../../shared/contracts/translation.ts'
import type { HostContext } from '../../types.ts'
import { ReaderError } from '../../lib/errors.ts'
import { anonymousTranslate } from './providers.ts'
import { createTranslationCache } from './store.ts'

const MAX_BATCH_ITEMS = 100
const MAX_BATCH_CHARS = 60_000
const MAX_TEXT_CHARS = 4_000
const BATCH_CONCURRENCY = 2

const PROVIDER_NAMES: Record<string, string> = {
  google: 'Google 翻译',
  bing: 'Bing 翻译',
  llm: '模型翻译',
}
const MODEL_PROVIDERS = new Set(['llm'])
const FALLBACK_PROVIDERS = ['bing', 'google']
const ANONYMOUS_PROVIDERS = new Set(FALLBACK_PROVIDERS)

export interface TranslationServiceOptions {
  dataDir: string
  ctx?: HostContext
}

function translatorOf(ctx?: HostContext): any {
  return ctx?.get?.('translator')
}

/**
 * DSH translator requires a live Host Session for an uncached model translation.
 * Client retain does not keep its Host Agent alive, so resume the bound Session
 * before translating; an already-live Session is left untouched.
 */
async function ensureModelSessionActive(ctx: HostContext | undefined, sessionId: string): Promise<void> {
  const sessions = ctx?.get?.('sessions') as { get?: (id: string) => unknown } | undefined
  if (sessions && typeof sessions.get === 'function' && sessions.get(sessionId)) return
  const controller = ctx?.get?.('sessionController') as {
    resolveAgent?: (id: string) => Promise<{ error?: { message?: unknown } }>
  } | undefined
  if (!controller || typeof controller.resolveAgent !== 'function') return
  const result = await controller.resolveAgent(sessionId)
  if (result && typeof result === 'object' && 'error' in result) {
    const message = typeof result.error?.message === 'string' ? result.error.message : '无法激活伴读会话'
    throw new Error(message)
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function providerInfo(id: string): TranslationProviderInfo {
  return { id, name: PROVIDER_NAMES[id] ?? id, paid: MODEL_PROVIDERS.has(id) }
}

export function createTranslationService(options: TranslationServiceOptions) {
  const cache = createTranslationCache(options.dataDir)
  const active = new Set<AbortController>()

  function controllerOf(): AbortController {
    const controller = new AbortController()
    active.add(controller)
    return controller
  }

  function release(controller: AbortController): void {
    active.delete(controller)
  }

  async function translationProviders(): Promise<TranslationProviderList> {
    const translator = translatorOf(options.ctx)
    let available: string[] = []
    if (translator && typeof translator.availableProviders === 'function') {
      try {
        const providers = await translator.availableProviders()
        available = (Array.isArray(providers) ? providers : [])
          .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
      } catch {
        available = []
      }
    }
    // The experimental translator service is opt-in. Bing/Google are still
    // reachable directly, so the picker must not disappear when it is absent.
    const providers = [...new Set([...available, ...FALLBACK_PROVIDERS])]
    return { available: true, providers: providers.map(providerInfo) }
  }

  function requestOf(input: any, text: string): any {
    const targetLanguage = typeof input?.targetLanguage === 'string' ? input.targetLanguage.trim() : 'zh-CN'
    if (!targetLanguage) throw new ReaderError('translation-invalid', '缺少目标语言')
    if (!text.trim()) throw new ReaderError('translation-empty', '没有可翻译的文本')
    if (text.length > MAX_TEXT_CHARS) {
      throw new ReaderError('translation-too-long', `单段最多翻译 ${MAX_TEXT_CHARS} 个字符`)
    }
    const provider = typeof input?.provider === 'string' && input.provider && input.provider !== 'auto'
      ? input.provider
      : undefined
    const sourceLanguage = typeof input?.sourceLanguage === 'string' && input.sourceLanguage.trim()
      ? input.sourceLanguage.trim()
      : undefined
    const sessionId = typeof input?.sessionId === 'string' && input.sessionId ? input.sessionId : undefined
    return {
      text,
      targetLanguage,
      ...(provider ? { provider } : {}),
      ...(sourceLanguage ? { sourceLanguage } : {}),
      // Anonymous google/bing must not be written through a Session; only model
      // translation needs one.
      ...(provider && MODEL_PROVIDERS.has(provider) && sessionId ? { sessionId } : {}),
    }
  }

  async function translateOne(input: any, text: string, signal?: AbortSignal): Promise<TranslationResult> {
    if (signal?.aborted) throw new ReaderError('translation-cancelled', '翻译已取消')
    const request = requestOf(input, text)
    const translator = translatorOf(options.ctx)
    const modernTranslator = translator
      && typeof translator.resolve === 'function'
      && typeof translator.translate === 'function'
      ? translator
      : null
    let spec: any
    let provider: string
    let sourceLanguage: string
    let targetLanguage: string
    if (modernTranslator) {
      try {
        spec = modernTranslator.resolve(request)
      } catch (error) {
        throw new ReaderError('translation-invalid', messageOf(error))
      }
      provider = typeof spec?.provider === 'string' ? spec.provider : 'unknown'
      sourceLanguage = typeof spec?.sourceLanguage === 'string' ? spec.sourceLanguage : 'auto'
      targetLanguage = typeof spec?.targetLanguage === 'string' ? spec.targetLanguage : request.targetLanguage
    } else {
      provider = request.provider ?? 'bing'
      if (MODEL_PROVIDERS.has(provider)) {
        throw new ReaderError('translation-unavailable', '模型翻译需要宿主启用 translator 服务')
      }
      // Anonymous fallback only speaks bing/google; any other id would be silently
      // sent to Bing while the result and cache claim the requested provider.
      if (!ANONYMOUS_PROVIDERS.has(provider)) {
        throw new ReaderError('translation-unavailable', `不支持的翻译服务：${provider}`)
      }
      sourceLanguage = request.sourceLanguage ?? 'auto'
      targetLanguage = request.targetLanguage
    }
    const cacheEpoch = cache.epoch()
    const cached = await cache.get({ provider, sourceLanguage, targetLanguage, text })
    if (cached) return { text: cached.text, provider, targetLanguage, cached: true }
    if (signal?.aborted) throw new ReaderError('translation-cancelled', '翻译已取消')
    let translated: string
    try {
      if (modernTranslator && provider === 'llm') {
        const sessionId = spec?.sessionId ?? request.sessionId
        if (typeof sessionId === 'string' && sessionId) {
          await ensureModelSessionActive(options.ctx, sessionId)
        }
      }
      translated = modernTranslator
        ? await modernTranslator.translate(spec, signal)
        : await anonymousTranslate(provider as 'bing' | 'google', text, sourceLanguage, targetLanguage, signal)
    } catch (error) {
      if (signal?.aborted) throw new ReaderError('translation-cancelled', '翻译已取消')
      throw new ReaderError('translation-failed', `翻译失败：${messageOf(error)}`, true)
    }
    if (signal?.aborted) throw new ReaderError('translation-cancelled', '翻译已取消')
    if (typeof translated !== 'string' || !translated.trim()) {
      throw new ReaderError('translation-empty', '翻译服务没有返回文本')
    }
    await cache.set({
      provider,
      sourceLanguage,
      targetLanguage,
      sourceText: text,
      text: translated,
    }, cacheEpoch)
    return { text: translated, provider, targetLanguage, cached: false }
  }

  async function translate(input: any = {}): Promise<TranslationResult> {
    const text = typeof input?.text === 'string' ? input.text : ''
    const controller = controllerOf()
    try {
      return await translateOne(input, text, controller.signal)
    } finally {
      release(controller)
    }
  }

  async function translateBatch(input: any = {}): Promise<TranslationBatchResult> {
    const rawItems: TranslationBatchRequestItem[] = Array.isArray(input?.items) ? input.items : []
    if (rawItems.length > MAX_BATCH_ITEMS) {
      throw new ReaderError('translation-too-long', `一次最多翻译 ${MAX_BATCH_ITEMS} 段`)
    }
    const items = rawItems
      .map(item => ({
        id: typeof item?.id === 'string' ? item.id : '',
        text: typeof item?.text === 'string' ? item.text : '',
      }))
      .filter(item => item.id && item.text.trim())
    const total = items.reduce((sum, item) => sum + item.text.length, 0)
    if (total > MAX_BATCH_CHARS) {
      throw new ReaderError('translation-too-long', `一次翻译请控制在 ${MAX_BATCH_CHARS} 个字符内`)
    }
    const results = new Array<TranslationBatchResultItem>(items.length)
    let next = 0
    const controller = controllerOf()
    const signal = controller.signal
    const fail = (index: number, error: unknown) => {
      const item = items[index]
      results[index] = {
        id: item.id,
        text: '',
        provider: '',
        cached: false,
        error: error instanceof ReaderError ? error.message : messageOf(error),
      }
    }
    const worker = async () => {
      while (next < items.length && !signal.aborted) {
        const index = next++
        const item = items[index]
        try {
          const result = await translateOne(input, item.text, signal)
          results[index] = { id: item.id, ...result }
        } catch (error) {
          if (signal.aborted) return
          fail(index, error)
        }
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(BATCH_CONCURRENCY, items.length) }, () => worker()))
      if (signal.aborted) throw new ReaderError('translation-cancelled', '翻译已取消')
    } finally {
      release(controller)
    }
    return {
      targetLanguage: typeof input?.targetLanguage === 'string' && input.targetLanguage.trim()
        ? input.targetLanguage.trim()
        : 'zh-CN',
      items: results.filter(Boolean),
    }
  }

  async function translationCacheClear(): Promise<{ cleared: true }> {
    await cache.clear()
    return { cleared: true }
  }

  async function translationCacheStats(): Promise<{ entries: number }> {
    return await cache.stats()
  }

  async function translationCancel(): Promise<{ cancelled: number }> {
    const cancelled = active.size
    for (const controller of [...active]) controller.abort()
    return { cancelled }
  }

  return {
    translationProviders,
    translate,
    translateBatch,
    translationCancel,
    translationCacheClear,
    translationCacheStats,
  }
}
