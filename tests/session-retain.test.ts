import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { useCompanion } from '../src/client/modules/companion/use-companion.ts'

const globalAny = globalThis as any

const settle = async (rounds = 8) => {
  for (let index = 0; index < rounds; index += 1) await new Promise(resolve => setImmediate(resolve))
}

/** 最小 React harness：驱动 useCompanion 的 state、ref 与会话绑定。 */
function companionHarness() {
  const slots: any[] = []
  let hookIndex = 0
  globalAny.window = {
    innerWidth: 1440,
    setTimeout: () => 0,
    clearTimeout: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  const React = {
    createElement: () => null,
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      return [slots[index], (value: any) => { slots[index] = typeof value === 'function' ? value(slots[index]) : value }]
    },
    useRef(initial: any) {
      const index = hookIndex++
      slots[index] ??= { current: initial }
      return slots[index]
    },
    useCallback: (callback: any) => callback,
    useMemo: (factory: any) => factory(),
    useEffect: () => {},
    useSyncExternalStore: (_subscribe: any, getSnapshot: any) => getSnapshot(),
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') {
      return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    }
    throw new Error(`unexpected require: ${name}`)
  })
  return {
    render<T>(hook: () => T): T {
      hookIndex = 0
      return hook()
    },
  }
}

const screen: any = {
  kind: 'book',
  detail: { book: { id: 'b1', title: '三体' }, toc: [], progress: null },
  content: { chapterId: 'c001', title: '第一章', blocks: [] },
}

/** retain 抛 `unknown session` 的运行时；`create` 只记录是否走到新建分支。 */
function retainHarness(alive: () => any) {
  const harness = companionHarness()
  const rpc: Array<{ endpoint: string; payload: any }> = []
  const forgotten: string[] = []
  const runtime = {
    sessions: {
      retain() { throw new Error('sessions.retain: unknown session') },
      async create() { return 's-new' },
    },
  }
  const call = async (endpoint: string, payload: any) => {
    rpc.push({ endpoint, payload })
    return endpoint === 'sessionAlive' ? alive() : {}
  }
  const hook = () => useCompanion({
    runtime, call, t: (key: string) => key, screen, workspaceId: 'w1', workspaceLanguage: 'zh' as const,
    activeSessionId: null, nativeMode: false, rememberSession: () => {},
    forgetSession: (bookId: string) => { forgotten.push(bookId) },
  })
  return { harness, hook, rpc, forgotten }
}

/** BUG-294：retain 报 unknown session 只是缓存 miss，宿主仍报 alive 时不得解绑或清除映射。 */
test('retain_unknown_session_keeps_live_session', async () => {
  const { harness, hook, rpc, forgotten } = retainHarness(() => ({ alive: true }))
  let model = harness.render(hook)
  await assert.rejects(model.ensureSession(), /loadFailed/)
  await settle()
  model = harness.render(hook)
  assert.deepEqual(forgotten, [], '会话仍在时不清除映射')
  assert.equal(
    rpc.some(entry => entry.endpoint === 'session' && entry.payload?.sessionId === null),
    false,
    '会话仍在时不解绑',
  )
  assert.equal(model.chatBinding, null)
  assert.match(model.chatError, /loadFailed/)
  assert.match(model.chatError, /sessions\.retain: unknown session/, '按普通加载失败处理')
  assert.doesNotMatch(model.chatError, /chatSessionLost/)
})

/** BUG-294：`sessionAlive` 明确返回 alive=false 才解绑并清除映射。 */
test('retain_unknown_session_drops_dead_session', async () => {
  const { harness, hook, rpc, forgotten } = retainHarness(() => ({ alive: false }))
  let model = harness.render(hook)
  await assert.rejects(model.ensureSession(), /loadFailed/)
  await settle()
  model = harness.render(hook)
  assert.deepEqual(forgotten, ['b1'], '确认消失后清除映射')
  assert.deepEqual(
    rpc.filter(entry => entry.endpoint === 'session' && entry.payload?.sessionId === null),
    [{ endpoint: 'session', payload: { bookId: 'b1', sessionId: null } }],
    '确认消失后解绑',
  )
  assert.equal(model.chatBinding, null)
  assert.equal(model.chatError, 'chatSessionLost')
})
