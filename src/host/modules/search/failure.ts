import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { ReaderError, errorRetryable } from '../../lib/errors.ts'

function localized(language: WorkspaceLanguage, zh: string, en: string): string {
  return language === 'en' ? en : zh
}

/** Map one provider exception onto the stable search error contract. */
export function providerFailure(name: string, error: unknown, language: WorkspaceLanguage): ReaderError {
  const reason = error instanceof Error ? error.message : String(error)
  const retryable = errorRetryable(error)
  return new ReaderError(
    retryable ? 'search-provider-unavailable' : 'search-provider-invalid',
    localized(
      language,
      retryable
        ? `检索 Provider ${name} 暂时不可用：${reason}`
        : `检索 Provider ${name} 配置或请求无效：${reason}`,
      retryable
        ? `Search provider ${name} is temporarily unavailable: ${reason}`
        : `Search provider ${name} has an invalid configuration or request: ${reason}`,
    ),
    retryable,
  )
}

/** Failure before a provider could handle the request (settings or selection). */
export function providerInitFailure(error: unknown, language: WorkspaceLanguage): ReaderError {
  const reason = error instanceof Error ? error.message : String(error)
  const retryable = errorRetryable(error)
  return new ReaderError(
    retryable ? 'search-provider-unavailable' : 'search-provider-invalid',
    localized(
      language,
      retryable
        ? `检索 Provider 初始化失败：${reason}`
        : `检索 Provider 配置或选择无效：${reason}`,
      retryable
        ? `Search provider could not start: ${reason}`
        : `Search provider configuration or selection is invalid: ${reason}`,
    ),
    retryable,
  )
}