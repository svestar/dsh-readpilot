import type { RpcResponse } from '../../shared/contract.ts'
import type { CallRpc } from '../types.ts'

/** 耗时日志开关：`localStorage` 里该键为 `1` 时记录每次调用。 */
export const RPC_TIMING_KEY = 'dsh-readpilot.rpc-log'
/** 保留的最近记录条数；更早的记录被丢弃。 */
const RPC_TIMING_LIMIT = 50

export interface RpcTiming {
  /** 调用方传入的方法名，例如 `notes.list`。 */
  method: string
  /** 从发出请求到拿到结果的往返毫秒数。 */
  ms: number
  /** 这次调用是否成功；失败同样记录，便于定位慢在错误路径上。 */
  ok: boolean
}

const timings: RpcTiming[] = []

/** 最近若干条耗时记录，最新的在末尾；开关关闭时恒为空数组。 */
export function readRpcTimings(): RpcTiming[] {
  return timings.slice()
}

/** 开关只在创建调用器时读一次，所以关闭时每次调用不额外读存储。 */
function rpcTimingEnabled(): boolean {
  try {
    return window.localStorage.getItem(RPC_TIMING_KEY) === '1'
  } catch {
    return false
  }
}

function recordRpcTiming(method: string, started: number, ok: boolean): void {
  const ms = Math.round(performance.now() - started)
  timings.push({ method, ms, ok })
  if (timings.length > RPC_TIMING_LIMIT) timings.shift()
  console.info(`[dsh-readpilot] rpc ${method} ${ms}ms ${ok ? 'ok' : 'failed'}`)
}

function codedError(message: string, code: string, retryable = false): Error & { code: string; retryable: boolean } {
  const error = new Error(message) as Error & { code: string; retryable: boolean }
  error.code = code
  error.retryable = retryable
  return error
}

/**
 * The one browser-side RPC caller: POST `{ endpoint, payload }`, unwrap the
 * envelope, and re-attach the Host error `code` to the thrown Error.
 *
 * `isReady` is optional so unit tests can call it without a Host connection;
 * the panel passes a check for the connection service it binds at apply time.
 */
export function createRpc(path: string, isReady?: () => boolean): CallRpc {
  const request = async (endpoint: string, payload?: unknown): Promise<any> => {
    if (isReady && !isReady()) throw codedError('连接服务不可用', 'client-offline', true)
    // Module operations use `notes.list` style names; the wire carries the
    // module endpoint plus an `action` field, as the Host handlers expect.
    const dot = endpoint.indexOf('.')
    const wireEndpoint = dot >= 0 ? endpoint.slice(0, dot) : endpoint
    const wirePayload = dot >= 0
      ? { ...(payload as Record<string, unknown> | undefined ?? {}), action: endpoint.slice(dot + 1) }
      : payload ?? null
    let response: Response
    try {
      response = await fetch(path, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ endpoint: wireEndpoint, payload: wirePayload }),
      })
    } catch (error) {
      throw codedError(
        `无法连接阅读器服务：${error instanceof Error ? error.message : String(error)}`,
        'client-connect-failed',
        true,
      )
    }

    let result: RpcResponse<unknown> | null = null
    try {
      result = await response.json() as RpcResponse<unknown>
    } catch {
      result = null
    }
    if (!result) throw codedError(`阅读器服务返回了无效响应（HTTP ${response.status}）`, 'client-invalid-response', true)
    if (result.ok !== true) {
      throw codedError(
        result.error?.message || `请求失败（HTTP ${response.status}）`,
        result.error?.code || 'client-request-failed',
        result.error?.retryable === true,
      )
    }
    return result.value
  }

  // 关闭时直接返回原调用器：没有计时、没有分支，浏览器网络面板里看不到的额外开销也没有。
  if (!rpcTimingEnabled()) return request
  // 打开后在控制台暴露读取入口，浏览器里可以直接拿到最近记录做归因。
  ;(window as any).dshReadpilotRpcTimings = readRpcTimings
  return async (endpoint: string, payload?: unknown): Promise<any> => {
    const started = performance.now()
    try {
      const value = await request(endpoint, payload)
      recordRpcTiming(endpoint, started, true)
      return value
    } catch (error) {
      recordRpcTiming(endpoint, started, false)
      throw error
    }
  }
}
