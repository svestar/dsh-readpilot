import type { CallRpc } from '../../lib/types.ts'

/**
 * 只有宿主明确返回的结构化错误码才表示会话已消失。
 * 消息文本还承载模型/provider 配置错误，不能用来推断会话状态。
 */
const MISSING_SESSION_CODES = new Set(['session-not-found'])

/** True when a companion session was deleted or is otherwise gone. */
export function isMissingSessionError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && MISSING_SESSION_CODES.has(code)
}

interface ExistingSessionOptions {
  sessionId: string
  bookId: string
  call: CallRpc
  bind: (sessionId: string) => unknown
  forget: (bookId: string) => void
  release: () => void
  bindError: string
}

/**
 * 复用该书已绑定的会话。只有 `sessionAlive` 明确返回 `alive === false` 才解绑并清除映射；
 * 检查失败或绑定失败都抛给调用方，保留映射以便重试。
 */
export async function reuseExistingSession(options: ExistingSessionOptions): Promise<boolean> {
  const alive = (await options.call('sessionAlive', { sessionId: options.sessionId }))?.alive !== false
  if (!alive) {
    await options.call('session', { bookId: options.bookId, sessionId: null }).catch(() => {})
    options.forget(options.bookId)
    options.release()
    return false
  }
  if (!options.bind(options.sessionId)) throw new Error(options.bindError)
  return true
}
