export const TRANSLATION_TARGET_KEY = 'dsh-readpilot.translation-target'
export const TRANSLATION_PROVIDER_KEY = 'dsh-readpilot.translation-provider'
export const TRANSLATION_NOTICE_KEY = 'dsh-readpilot.translation-notice'
export const DEFAULT_TRANSLATION_TARGET = 'zh-CN'
export const DEFAULT_TRANSLATION_PROVIDER = 'bing'

const LEGACY_PROVIDER_ALIASES: Record<string, string> = {
  'deepseek-account': 'llm',
  'deepseek-official': 'llm',
}

const noticeListeners = new Set<() => void>()
let noticeStorageBound = false

function notifyNotice(): void {
  for (const listener of [...noticeListeners]) listener()
}

function onStorage(event: StorageEvent): void {
  if (event.key === null || event.key === TRANSLATION_NOTICE_KEY) notifyNotice()
}

export const TRANSLATION_TARGETS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'zh-CN', label: '简体中文' },
  { id: 'zh-TW', label: '繁體中文' },
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' },
  { id: 'ko', label: '한국어' },
  { id: 'fr', label: 'Français' },
  { id: 'de', label: 'Deutsch' },
  { id: 'es', label: 'Español' },
  { id: 'ru', label: 'Русский' },
]

export function readTranslationTarget(): string {
  try {
    const value = window.localStorage.getItem(TRANSLATION_TARGET_KEY)
    return typeof value === 'string' && value ? value : DEFAULT_TRANSLATION_TARGET
  } catch {
    return DEFAULT_TRANSLATION_TARGET
  }
}

export function saveTranslationTarget(value: string): void {
  try {
    window.localStorage.setItem(TRANSLATION_TARGET_KEY, value)
  } catch {
    // Translation preference persistence is best effort.
  }
}

/** Map retired DeepSeek provider ids to the 0.4 model provider and drop empty values. */
export function normalizeTranslationProvider(value: unknown): string {
  if (typeof value !== 'string' || !value || value === 'auto') return DEFAULT_TRANSLATION_PROVIDER
  return LEGACY_PROVIDER_ALIASES[value] ?? value
}

export function readTranslationProvider(): string {
  try {
    return normalizeTranslationProvider(window.localStorage.getItem(TRANSLATION_PROVIDER_KEY))
  } catch {
    return DEFAULT_TRANSLATION_PROVIDER
  }
}

export function saveTranslationProvider(value: string): void {
  try {
    window.localStorage.setItem(TRANSLATION_PROVIDER_KEY, normalizeTranslationProvider(value))
  } catch {
    // Translation preference persistence is best effort.
  }
}

export function readTranslationNotice(): boolean {
  try {
    return window.localStorage.getItem(TRANSLATION_NOTICE_KEY) === 'acknowledged'
  } catch {
    return false
  }
}

export function saveTranslationNotice(value: boolean): void {
  try {
    window.localStorage.setItem(TRANSLATION_NOTICE_KEY, value ? 'acknowledged' : '')
  } catch {
    // Translation preference persistence is best effort.
  }
  notifyNotice()
}

/** Keep every mounted reading view and browser tab in sync when consent changes. */
export function subscribeTranslationNotice(listener: () => void): () => void {
  noticeListeners.add(listener)
  if (!noticeStorageBound && typeof window !== 'undefined'
    && typeof window.addEventListener === 'function') {
    noticeStorageBound = true
    window.addEventListener('storage', onStorage)
  }
  return () => { noticeListeners.delete(listener) }
}

export type TranslationConsentStep = 'disable' | 'translate' | 'notice'

/** 主开关点击后的走向：已开启则关闭；未确认隐私先弹窗，确认后才开启。 */
export function translationConsentStep(acknowledged: boolean, enabled: boolean): TranslationConsentStep {
  if (enabled) return 'disable'
  return acknowledged ? 'translate' : 'notice'
}
