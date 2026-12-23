import type { CallRpc } from '../../lib/types.ts'
import type { CompanionSessionPayload } from '../../../shared/contracts/companion.ts'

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

interface UnbindOptions {
  call: CallRpc
  bookId: string
  /** 只有该书当前映射仍是这个会话时才清除，避免误删等待期间新选的映射。 */
  expectedSessionId?: string
}

/** 解绑一本书的会话映射；解绑失败不阻断调用方，映射留给下一次复用确认。 */
export async function unbindSession(options: UnbindOptions): Promise<void> {
  const payload: CompanionSessionPayload = {
    bookId: options.bookId,
    sessionId: null,
    ...(options.expectedSessionId ? { expectedSessionId: options.expectedSessionId } : {}),
  }
  await options.call('session', payload).catch(() => {})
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
    await unbindSession({ call: options.call, bookId: options.bookId, expectedSessionId: options.sessionId })
    // 解绑也是异步的：期间用户可能已选了别的会话，过期结果不得清映射或改绑定。
    if (options.current && !options.current()) throw new StaleSessionBinding()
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

interface CreateSessionOptions {
  bookId: string
  /** 发起新建时客户端记录的映射预期：宿主据此 CAS，过期的新建不能覆盖用户新选。 */
  expectedSessionId: string | null
  call: CallRpc
  /** 在书库工作区新建会话。 */
  create: () => Promise<string>
  bind: (sessionId: string) => any
  bindError: string
  remember: (bookId: string, sessionId: string) => void
  forget: (bookId: string) => void
  clearNewConversation: () => void
  /** 绑定后的初始化：只读策略与重命名。 */
  prepare: (sessionId: string, reference: any) => Promise<void>
  /** 发起时的绑定是否仍是当前绑定；每次 await 之后都重新校验。 */
  current: () => boolean
  /** 当前绑定 token，随绑定变化而变。 */
  token: () => BindingToken
  /** 过期清理时客户端当前指向的会话，用于把被本次暂占的宿主映射恢复一致。 */
  currentSessionId: () => string | null
}

/** 新建并绑定的结果：发送阶段必须沿用这里的 reference 与 token，不能按当前绑定重算。 */
export interface CompanionSessionResult {
  sessionId: string
  reference: any
  token: BindingToken
}

/** 过期新建的写入已成功时撤回：只在宿主仍映射本次会话时改回客户端当前选择或解绑。 */
async function restoreStaleCreate(options: CreateSessionOptions, session: string): Promise<void> {
  // 当前选择属于切换后的另一本书：不能写到旧书上，只撤回本次暂占的旧书映射。
  if (options.token().bookId !== options.bookId) {
    await unbindSession({ call: options.call, bookId: options.bookId, expectedSessionId: session })
    return
  }
  const selected = options.currentSessionId()
  if (selected === session) return
  if (selected) {
    await options.call('session', { bookId: options.bookId, sessionId: selected, expectedSessionId: session }).catch(() => {})
    return
  }
  await unbindSession({ call: options.call, bookId: options.bookId, expectedSessionId: session })
}

/**
 * 新建并绑定一个伴读会话。新建、写映射与初始化都是异步的：期间用户可能已改选会话，
 * 过期流程只撤掉自己写下的映射，既不覆盖本地映射也不抢占绑定。
 */
export async function createCompanionSession(options: CreateSessionOptions): Promise<CompanionSessionResult> {
  let session: string
  try {
    session = await options.create()
  } catch {
    throw new Error(options.bindError)
  }
  if (!options.current()) throw new StaleSessionBinding()
  const commit = (expectedSessionId: string | null) => options.call('session', {
    bookId: options.bookId,
    sessionId: session,
    provisional: true,
    expectedSessionId,
  })
  const reconcile = (actual: string | null | undefined) => {
    if (actual === undefined) return
    if (actual) options.remember(options.bookId, actual)
    else options.forget(options.bookId)
  }
  let binding = await commit(options.expectedSessionId)
  let committed = binding?.conflict !== true
  if (!options.current()) {
    // 写入被 CAS 拒绝时宿主映射已变化：不得解绑，否则会删掉用户新选的映射。
    if (committed) await restoreStaleCreate(options, session)
    throw new StaleSessionBinding()
  }
  if (!committed) {
    // 发起时的映射预期已过期：用宿主实际映射条件重试本次已建会话；成功前不改本地绑定，避免 effect 提前释放。
    const actual = binding?.currentSessionId
    if (actual === undefined || actual === session) throw new Error(options.bindError)
    try {
      binding = await commit(actual)
    } catch (error) {
      // 重试写结果不确定：重新读取宿主权威映射对账，避免沿用重试前 actual 覆盖已提交的新会话或错绑并发改绑。
      if (options.current()) {
        try {
          const latest = await options.call('state')
          const sessions = latest?.sessions
          if (options.current() && sessions && typeof sessions === 'object') reconcile(sessions[options.bookId]?.sessionId ?? null)
        } catch {
          // 权威映射查询失败时保留本地预期，下一次条件写会按冲突重新校准。
        }
      }
      throw error
    }
    committed = binding?.conflict !== true
    if (!options.current()) {
      if (committed) await restoreStaleCreate(options, session)
      throw new StaleSessionBinding()
    }
    if (!committed) {
      reconcile(binding?.currentSessionId)
      throw new Error(options.bindError)
    }
  }
  options.remember(options.bookId, session)
  const reference = options.bind(session)
  if (!reference) throw new Error(options.bindError)
  options.clearNewConversation()
  const token = options.token()
  await options.prepare(session, reference)
  if (!sameBinding(token, options.token())) throw new StaleSessionBinding()
  return { sessionId: session, reference, token }
}

interface LostSessionOptions {
  call: CallRpc
  bookId: string
  /** 确认消失的会话；宿主只在该书仍指向它时清除映射。 */
  expectedSessionId?: string
  /** 解绑等待结束时是否仍是发起时的绑定；换掉就作废，不动新绑定。 */
  current: () => boolean
  forget: (bookId: string) => void
  release: () => void
}

/** 会话确认消失后解绑并释放：解绑带预期会话条件，等待期间换了绑定则静默作废。 */
export async function dropLostSession(options: LostSessionOptions): Promise<void> {
  await unbindSession(options)
  if (!options.current()) throw new StaleSessionBinding()
  options.forget(options.bookId)
  options.release()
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
