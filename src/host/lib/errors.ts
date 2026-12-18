/** 内部异常对外的通用消息，不泄露底层细节或路径。 */
export const INTERNAL_ERROR_MESSAGE = '插件内部错误'

/** An Error with a stable `code` and an optional retry hint for callers. */
export class PluginError extends Error {
  readonly code: string
  readonly retryable: boolean

  constructor(code: string, message: string, retryable = false) {
    super(message)
    this.name = 'PluginError'
    this.code = code
    this.retryable = retryable
  }
}

/** The reader's domain error; same wire shape as `PluginError`. */
export class ReaderError extends PluginError {
  constructor(code: string, message: string, retryable = false) {
    super(code, message, retryable)
    this.name = 'ReaderError'
  }
}

/** Read a stable error code from any thrown value. */
export function errorCode(error: unknown, fallback: string): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && code !== '' ? code : fallback
}

/** Read an explicit retry hint; errors without one are treated as final. */
export function errorRetryable(error: unknown): boolean {
  const retryable = (error as { retryable?: unknown } | null)?.retryable
  return retryable === true
}
