import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { useCompanion } from '../src/client/modules/companion/use-companion.ts'
import { createCompanionService } from '../src/host/modules/companion/service.ts'

const globalAny = globalThis as any

const settle = async (rounds = 8) => {
  for (let index = 0; index < rounds; index += 1) await new Promise(resolve => setImmediate(resolve))
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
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

/**
 * retain 成功的运行时：`s1` 的 ready 由测试决定何时失败。
 * 第一次存活检查用 `firstAlive`，之后的检查挂起，由测试决定何时返回。
 */
function confirmationHarness(options: { firstAlive: any }) {
  const harness = companionHarness()
  const rpc: Array<{ endpoint: string; payload: any }> = []
  const forgotten: string[] = []
  const retained: string[] = []
  const ready = deferred<void>()
  const confirmation = deferred<any>()
  let aliveChecks = 0
  const referenceOf = (sessionId: string) => ({
    ready: sessionId === 's1' ? ready.promise : Promise.resolve(),
    release() {},
    binding: {
      eventSource: { getSnapshot: () => ({ entries: [], hasMore: false }), subscribe: () => () => {} },
      session: {
        getSnapshot: () => ({ running: false }),
        subscribe: () => () => {},
        rename: async () => ({ ok: true }),
        loadOlder: async () => {},
        prompt: async () => ({ ok: true }),
      },
    },
  })
  const runtime = {
    sessions: {
      retain(sessionId: string) { retained.push(sessionId); return referenceOf(sessionId) },
      async create() { return 's2' },
    },
  }
  const call = async (endpoint: string, payload: any) => {
    rpc.push({ endpoint, payload })
    if (endpoint !== 'sessionAlive') return {}
    aliveChecks += 1
    return aliveChecks === 1 ? options.firstAlive : confirmation.promise
  }
  const hook = () => useCompanion({
    runtime, call, t: (key: string) => key, screen, workspaceId: 'w1', workspaceLanguage: 'zh' as const,
    activeSessionId: 's1', nativeMode: false, rememberSession: () => {},
    forgetSession: (bookId: string) => { forgotten.push(bookId) },
  })
  return { harness, hook, rpc, forgotten, retained, ready, confirmation }
}

async function failedSessionThenNewConversation() {
  const harnessed = confirmationHarness({ firstAlive: { sessionId: 's1', alive: true } })
  let model = harnessed.harness.render(harnessed.hook)
  await model.ensureSession()
  harnessed.ready.reject(new Error('sessions.retain: unknown session'))
  await settle()
  model = harnessed.harness.render(harnessed.hook)
  await model.ensureSession({ fresh: true })
  return { ...harnessed, model: () => harnessed.harness.render(harnessed.hook) }
}

/** BUG-311：旧会话的死亡确认迟到时，用户新选的会话不得被释放或解绑。 */
test('stale_dead_session_confirmation_keeps_the_new_binding', async () => {
  const { rpc, forgotten, confirmation, model } = await failedSessionThenNewConversation()
  confirmation.resolve({ sessionId: 's1', alive: false })
  await settle()
  assert.deepEqual(forgotten, [], '过期确认不得清除新绑定')
  assert.deepEqual(
    rpc.filter(entry => entry.endpoint === 'session' && entry.payload?.sessionId === null),
    [],
    '过期确认不得解绑新会话',
  )
  assert.equal(model().chatBinding?.sessionId, 's2', '新会话保持绑定')
  assert.equal(model().chatError, '')
})

/** BUG-311：旧会话仍存活时，失败错误只能留在旧会话上，不能写到新会话。 */
test('stale_alive_confirmation_does_not_report_on_the_new_binding', async () => {
  const { forgotten, confirmation, model } = await failedSessionThenNewConversation()
  confirmation.resolve({ sessionId: 's1', alive: true })
  await settle()
  assert.deepEqual(forgotten, [])
  assert.equal(model().chatError, '', '过期失败不覆盖新会话的错误提示')
  assert.equal(model().chatBinding?.sessionId, 's2')
})

/** BUG-316：宿主确认会话已删除后，客户端要解绑并新建会话，而不是继续绑定旧 id。 */
test('deleted_session_is_unbound_and_recreated', async () => {
  const { harness, hook, rpc, forgotten, retained } = confirmationHarness({ firstAlive: { sessionId: 's1', alive: false } })
  const model = harness.render(hook)
  assert.equal(await model.ensureSession(), 's2', '确认删除后新建会话')
  assert.deepEqual(forgotten, ['b1'], '清除旧会话映射')
  assert.deepEqual(
    rpc.filter(entry => entry.endpoint === 'session' && entry.payload?.sessionId === null),
    [{ endpoint: 'session', payload: { bookId: 'b1', sessionId: null } }],
    '解绑已删除的会话',
  )
  assert.deepEqual(retained.filter(sessionId => sessionId === 's1'), [], '不再绑定已删除的会话')
  assert.ok(retained.includes('s2'))
})

function presenceService(ctx: any) {
  return createCompanionService({
    dataDir: 'unused',
    ctx,
    books: async () => [],
    progress: async () => ({}),
    librarySettings: async () => ({ workspaceLanguage: 'zh' }),
    workspaceLanguage: () => 'zh',
    updateSettings: async (current: any) => current,
    notes: { enabled: () => false, rebuild: async () => 0 },
    memory: { enabled: () => false, rebuild: async () => 0 },
    recentActions: () => [],
    readings: new Map(),
    contexts: new Map(),
  } as any)
}

/** BUG-316：会话删除由宿主的会话列表确认，不再只看归档 id。 */
test('session_alive_confirms_deleted_sessions_from_the_host', async () => {
  const ctx = {
    get(name: string) {
      if (name === 'workspaceRegistry') return { archivedSessionIds: ['archived-1'] }
      if (name === 'sessions') return { get: (id: string) => id === 'live-1' ? { append() {} } : undefined }
      if (name === 'sessionQuery') return { async listSessions() { return [{ header: { id: 'persisted-1' } }] } }
      return undefined
    },
  }
  const service = presenceService(ctx)
  assert.equal((await service.sessionAlive({ sessionId: 'live-1' })).alive, true, '内存中的会话算存活')
  assert.equal((await service.sessionAlive({ sessionId: 'persisted-1' })).alive, true, '会话列表里的会话算存活')
  assert.equal((await service.sessionAlive({ sessionId: 'deleted-1' })).alive, false, '权威列表确认不存在才算删除')
  assert.equal((await service.sessionAlive({ sessionId: 'archived-1' })).alive, false, '归档会话仍判为消失')
})

/** BUG-316：会话来源缺失或读取失败时不得把绑定判死。 */
test('session_alive_keeps_the_binding_when_the_host_cannot_confirm', async () => {
  const failing = {
    get: (name: string) => name === 'sessionQuery'
      ? { async listSessions() { throw new Error('session list not ready') } }
      : undefined,
  }
  for (const ctx of [failing, { get: () => undefined }]) {
    assert.equal(
      (await presenceService(ctx).sessionAlive({ sessionId: 's1' })).alive,
      true,
      '来源不可用或不确定时保留绑定',
    )
  }
})
