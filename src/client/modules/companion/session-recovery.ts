import type { CallRpc } from '../../lib/types.ts'

/**
 * 会话已消失的结构化错误码：插件私有码与 DSH 运行时代码都接受。
 */
const MISSING_SESSION_CODES = new Set(['session-not-found', 'session/not-found'])

/**
 * DSH 的 retain 只抛普通 Error，没有错误码；只有这条 retain 消息能证明会话不存在。
 * 消息里还承载模型/provider 配置错误，因此不做 not found/closed/missing 之类的宽泛匹配。
 */
const RETAIN_MISSING_SESSION = /sessions\.retain: unknown session\b/i

/** 从 rpc 错误、`data.code` 与嵌套 `error.code` 归一化出结构化错误码。 */
function errorCodeOf(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined
  const value = error as { code?: unknown; data?: { code?: unknown } | null; error?: { code?: unknown } | null }
  for (const code of [value.code, value.data?.code, value.error?.code]) {
    if (typeof code === 'string' && code) return code
  }
  return undefined
}

function messageOfError(error: unknown): string | undefined {
  if (error instanceof Error) return error.message
  const message = (error as { message?: unknown } | null)?.message
  return typeof message === 'string' ? message : undefined
}

/** True when a companion session was deleted or is otherwise gone. */
export function isMissingSessionError(error: unknown): boolean {
  const code = errorCodeOf(error)
  // 带错误码的错误按码判断：配置错误的消息文本不能当成会话状态。
  if (code) return MISSING_SESSION_CODES.has(code)
  const message = messageOfError(error)
  return typeof message === 'string' && RETAIN_MISSING_SESSION.test(message)
}

/** 一次异步会话确认发起时的绑定：实例代次、绑定会话与当前书。 */
export interface BindingToken {
  epoch: number
  sessionId: string | null
  bookId: string | null
}

/** 绑定是否仍是发起异步确认时的那一个；实例卸载或换会话后都为 false。 */
export function sameBinding(token: BindingToken, current: BindingToken): boolean {
  return current.epoch === token.epoch
    && current.sessionId === token.sessionId
    && current.bookId === token.bookId
}

/** 异步确认回来时绑定已被换掉或实例已卸载：调用方静默放弃，不释放绑定也不写错误。 */
export class StaleSessionBinding extends Error {
  constructor() {
    super('stale session binding')
  }
}

interface ExistingSessionOptions {
  sessionId: string
  bookId: string
  call: CallRpc
  bind: (sessionId: string) => unknown
  forget: (bookId: string) => void
  release: () => void
  bindError: string
  /** 确认期间绑定是否仍是发起时的绑定；换掉就放弃，不动新绑定。 */
  current?: () => boolean
}

/**
 * 复用该书已绑定的会话。只有 `sessionAlive` 明确返回 `alive === false` 才解绑并清除映射；
 * 检查失败或绑定失败都抛给调用方，保留映射以便重试。
 */
export async function reuseExistingSession(options: ExistingSessionOptions): Promise<boolean> {
  const alive = (await options.call('sessionAlive', { sessionId: options.sessionId }))?.alive !== false
  // 确认是异步的：期间用户可能已选了别的会话或换了书，过期结果不得解绑、清映射或改写绑定。
  if (options.current && !options.current()) throw new StaleSessionBinding()
  if (!alive) {
    await options.call('session', { bookId: options.bookId, sessionId: null }).catch(() => {})
    options.forget(options.bookId)
    options.release()
    return false
  }
  if (!options.bind(options.sessionId)) throw new Error(options.bindError)
  return true
}

/** 宿主明确返回 `alive === false` 才算会话已删除；检查失败按仍存在处理。 */
export async function sessionGone(call: CallRpc, sessionId: string): Promise<boolean> {
  try {
    const result = await call('sessionAlive', { sessionId })
    return result.alive === false
  } catch {
    return false
  }
}

export type SessionConfirmation = 'gone' | 'alive' | 'stale'

/**
 * 二次确认会话是否已消失。确认期间绑定被换掉时返回 `stale`：
 * 调用方不得按这次结果释放引用或解绑，避免旧会话的迟到确认动到新会话。
 */
export async function confirmSessionGone(
  call: CallRpc,
  sessionId: string,
  current: () => boolean,
): Promise<SessionConfirmation> {
  const gone = await sessionGone(call, sessionId)
  if (!current()) return 'stale'
  return gone ? 'gone' : 'alive'
}

interface PromptRecoveryOptions {
  reference: any
  runPrompt: (reference: any) => Promise<void>
  /** 解绑、清除映射并释放引用。 */
  dropSession: () => Promise<void>
  /** 强制新建会话并返回绑定后的引用。 */
  createSession: () => Promise<any>
  /** 失败回来时绑定是否仍是发起时的绑定；换掉就不再解绑或重建。 */
  current?: () => boolean
}

/**
 * 发送一次；命中缺失会话错误时先清空旧绑定，再用新建的会话重试一次。
 * 旧会话已删除时不再 bind 旧 id——`sessionAlive` 可能仍返回 alive。
 */
export async function promptWithSessionRecovery(options: PromptRecoveryOptions): Promise<any> {
  try {
    await options.runPrompt(options.reference)
    return options.reference
  } catch (error) {
    if (!isMissingSessionError(error)) throw error
    // 失败可能回得很晚：期间用户已经换了会话，不能解绑新绑定或用新会话顶替它。
    if (options.current && !options.current()) throw new StaleSessionBinding()
    await options.dropSession()
    const reference = await options.createSession()
    await options.runPrompt(reference)
    return reference
  }
}
