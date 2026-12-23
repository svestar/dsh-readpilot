import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { useCompanion } from '../src/client/modules/companion/use-companion.ts'
import { StaleSessionBinding } from '../src/client/modules/companion/session-recovery.ts'
import { attachQuote, clearQuote, currentQuote } from '../src/client/modules/companion/conversation-quote.ts'
import { createCompanionService } from '../src/host/modules/companion/service.ts'
import { loadSessions, saveSessions } from '../src/host/modules/companion/session-store.ts'
import { companionHarness } from './support/companion-harness.ts'

const settle = async (rounds = 8) => {
  for (let index = 0; index < rounds; index += 1) await new Promise(resolve => setImmediate(resolve))
}

async function waitFor(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200 && !check(); attempt += 1) {
    await new Promise<void>(resolve => setTimeout(resolve, 1))
  }
  assert.equal(check(), true, '等待状态变化超时')
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => { resolve = res })
  return { promise, resolve }
}

function sessionReference(prompt: () => any = () => ({ ok: true })) {
  return { ready: Promise.resolve(), release() {}, binding: {
    eventSource: { getSnapshot: () => ({ entries: [], hasMore: false }), subscribe: () => () => {} },
    session: { getSnapshot: () => ({ running: false }), subscribe: () => () => {}, rename: async () => ({ ok: true }), loadOlder: async () => {}, prompt: async () => prompt() },
  } }
}

const screen: any = {
  kind: 'book',
  detail: { book: { id: 'b1', title: '三体' }, toc: [], progress: null },
  content: { chapterId: 'c001', title: '第一章', blocks: [] },
}

interface RaceHarnessOptions {
  /** 会话存活判定；缺省一律存活。 */
  alive?: Record<string, boolean>
  /** 会话存活判定挂起，由测试决定何时返回。 */
  aliveGate?: Promise<unknown>
  /** 解绑 RPC 挂起，由测试决定何时返回。 */
  unbindGate?: Promise<unknown>
  /** 空白会话清理挂起，用来在新建流程中间插入用户操作。 */
  cleanupGate?: Promise<unknown>
  /** 首次 prompt 挂起，由测试决定何时成功返回。 */
  promptGate?: Promise<any>
}

/** 每个会话一个引用；记录 RPC、映射写入与 prompt 目标，模拟宿主的会话映射。 */
function raceHarness(options: RaceHarnessOptions = {}) {
  const harness = companionHarness()
  const rpc: Array<{ endpoint: string; payload: any }> = []
  const forgotten: string[] = []
  const remembered: string[] = []
  const retained: string[] = []
  const prompts: string[] = []
  const referenceOf = (sessionId: string) => sessionReference(() => { prompts.push(sessionId); return options.promptGate ?? { ok: true } })
  const runtime = {
    sessions: {
      retain(sessionId: string) { retained.push(sessionId); return referenceOf(sessionId) },
      create: async () => 's-new',
    },
  }
  const call = async (endpoint: string, payload: any) => {
    rpc.push({ endpoint, payload })
    if (endpoint === 'sessionAlive') {
      const result = { sessionId: payload.sessionId, alive: options.alive?.[payload.sessionId] ?? true }
      return options.aliveGate ? options.aliveGate.then(() => result) : result
    }
    if (endpoint === 'session' && payload?.sessionId === null && options.unbindGate) return options.unbindGate
    if (endpoint === 'cleanupBlankSessions' && options.cleanupGate) return options.cleanupGate
    return {}
  }
  const hookFor = (activeSessionId: string | null) => () => useCompanion({
    runtime, call, t: (key: string) => key, screen, workspaceId: 'w1', workspaceLanguage: 'zh' as const,
    activeSessionId, nativeMode: false,
    rememberSession: (bookId: string, sessionId: string) => { remembered.push(`${bookId}:${sessionId}`) },
    forgetSession: (bookId: string) => { forgotten.push(bookId) },
  })
  return { harness, rpc, forgotten, remembered, retained, prompts, hookFor }
}

const unbindCalls = (race: { rpc: Array<{ endpoint: string; payload: any }> }) =>
  race.rpc.filter(entry => entry.endpoint === 'session' && entry.payload?.sessionId === null)

/** BUG-331：确认消失后的解绑还在等待时用户选了新会话，旧解绑不得清掉新绑定。 */
test('stale_unbind_keeps_the_new_selection', async () => {
  const gate = deferred<unknown>()
  const race = raceHarness({ alive: { s1: false }, unbindGate: gate.promise })
  const pending = race.harness.render(race.hookFor('s1')).ensureSession()
  await settle()
  assert.equal(await race.harness.render(race.hookFor('s1')).selectConversation('s2'), true, '用户在解绑等待期间改选 s2')
  gate.resolve({})
  await assert.rejects(pending, StaleSessionBinding)
  await settle()
  assert.deepEqual(race.forgotten, [], '过期解绑不得清除新绑定')
  assert.deepEqual(race.remembered, ['b1:s2'], '映射保持用户新选的会话')
  assert.deepEqual(unbindCalls(race).map(entry => entry.payload.expectedSessionId), ['s1'], '解绑带预期会话')
  const model = race.harness.render(race.hookFor('s1'))
  assert.equal(model.chatBinding?.sessionId, 's2', '新会话保持绑定')
  assert.equal(model.chatError, '', '过期解绑不得写错误到新会话')
})

/** BUG-332：新建流程等待期间用户换了会话，旧流程不得覆盖绑定，旧草稿不能发给新会话。 */
test('stale_creation_keeps_the_new_selection', async () => {
  const gate = deferred<unknown>()
  const race = raceHarness({ cleanupGate: gate.promise })
  let model = race.harness.render(race.hookFor(null))
  model.setDraft('旧草稿')
  model = race.harness.render(race.hookFor(null))
  const sending = model.send()
  await settle()
  assert.equal(await race.harness.render(race.hookFor(null)).selectConversation('s2'), true, '用户改选 s2')
  gate.resolve({})
  await sending
  await settle()
  assert.deepEqual(race.remembered, ['b1:s2'], '过期新建不得覆盖新绑定')
  assert.deepEqual(race.retained.filter(sessionId => sessionId === 's-new'), [], '过期新建不再绑定新会话')
  assert.deepEqual(race.prompts, [], '旧草稿不会发给新会话')
  model = race.harness.render(race.hookFor(null))
  assert.equal(model.chatBinding?.sessionId, 's2', '新会话保持绑定')
})

/** BUG-334：旧发送成功返回时用户已在新会话里输入，新草稿与引用都不能被清掉。 */
test('stale_success_keeps_the_new_draft', async () => {
  clearQuote()
  const gate = deferred<any>()
  const race = raceHarness({ promptGate: gate.promise })
  let model = race.harness.render(race.hookFor('s1'))
  model.setDraft('旧问题')
  model = race.harness.render(race.hookFor('s1'))
  const sending = model.send()
  await settle()
  assert.deepEqual(race.prompts, ['s1'], '旧会话先发出提问')
  assert.equal(await race.harness.render(race.hookFor('s1')).selectConversation('s2'), true, '用户改选 s2')
  model = race.harness.render(race.hookFor('s1'))
  model.setDraft('新草稿')
  attachQuote('新引用')
  gate.resolve({ ok: true })
  await sending
  await settle()
  model = race.harness.render(race.hookFor('s1'))
  assert.equal(model.draft, '新草稿', '旧发送成功不得清空新草稿')
  assert.equal(currentQuote(), '新引用', '旧发送成功不得清空全局引用')
  assert.equal(model.chatError, '', '过期成功不得写错误')
  clearQuote()
})

/** BUG-342：同一绑定下发送成功也不得清掉发送期间新输入的草稿与引用。 */
test('draft_and_quote_edited_during_the_send_survive_success', async () => {
  clearQuote()
  const gate = deferred<any>()
  const race = raceHarness({ promptGate: gate.promise })
  let model = race.harness.render(race.hookFor('s1'))
  model.setDraft('旧问题')
  model = race.harness.render(race.hookFor('s1'))
  const sending = model.send()
  await settle()
  assert.deepEqual(race.prompts, ['s1'], '旧问题先发出')
  model = race.harness.render(race.hookFor('s1'))
  model.setDraft('新草稿')
  attachQuote('新引用')
  gate.resolve({ ok: true })
  await sending
  await settle()
  model = race.harness.render(race.hookFor('s1'))
  assert.equal(model.draft, '新草稿', '发送期间的新草稿不被成功回调清空')
  assert.equal(currentQuote(), '新引用', '发送期间附加的引用不被清除')
  assert.equal(model.chatError, '')
  clearQuote()
})

/** BUG-343：选择会话等待期间发送流程已新建并绑定会话，旧选择必须作废。 */
test('stale_selection_yields_to_the_session_created_by_send', async () => {
  const gate = deferred<unknown>()
  const race = raceHarness({ aliveGate: gate.promise })
  let model = race.harness.render(race.hookFor(null))
  model.setDraft('问题')
  model = race.harness.render(race.hookFor(null))
  const selecting = model.selectConversation('s2')
  await settle()
  const sending = race.harness.render(race.hookFor(null)).send()
  await settle()
  assert.deepEqual(race.remembered, ['b1:s-new'], '发送流程先新建并绑定会话')
  gate.resolve({})
  assert.equal(await selecting, false, '过期选择静默作废')
  await sending
  await settle()
  assert.deepEqual(race.remembered, ['b1:s-new'], '过期选择不写映射')
  assert.deepEqual(race.retained.filter(sessionId => sessionId === 's2'), [], '过期选择不本地绑定')
  model = race.harness.render(race.hookFor(null))
  assert.equal(model.chatBinding?.sessionId, 's-new', '绑定保持发送创建的新会话')
  assert.equal(model.chatError, '', '过期选择不写错误')
})

/** 宿主服务：真实的 sessions.json，内存 readings/contexts 由测试控制。 */
function hostService(dataDir: string, readings: Map<string, any>, contexts: Map<string, any>) {
  return createCompanionService({
    dataDir,
    books: async () => [{ id: 'book-a', title: '旧书', format: 'txt' }, { id: 'book-b', title: '新书', format: 'txt' }],
    progress: async () => ({}),
    librarySettings: async () => ({ workspaceLanguage: 'zh' }),
    workspaceLanguage: () => 'zh',
    updateSettings: async (current: any) => current,
    notes: { enabled: () => false, rebuild: async () => 0 },
    memory: { enabled: () => false, rebuild: async () => 0 },
    recentActions: () => [],
    readings,
    contexts,
  } as any)
}

/** 接到真实宿主服务的 useCompanion 竞态夹具；可选择挂起首个 provisional 写入。 */
function hostRace(service: ReturnType<typeof hostService>, options: { activeSessionId?: string | null; gateProvisional?: Promise<unknown> } = {}) {
  const harness = companionHarness()
  const rpc: Array<{ endpoint: string; payload: any }> = []
  const remembered: string[] = []
  const prompts: string[] = []
  let gated = false
  const runtime = { sessions: {
    retain(sessionId: string) { return sessionReference(() => { prompts.push(sessionId); return { ok: true } }) },
    create: async () => 's-new',
  } }
  const call = async (endpoint: string, payload: any) => {
    rpc.push({ endpoint, payload })
    if (endpoint === 'sessionAlive') return { sessionId: payload.sessionId, alive: true }
    if (endpoint === 'session') {
      if (payload.provisional && options.gateProvisional && !gated) { gated = true; await options.gateProvisional }
      return service.setCompanionSession(payload)
    }
    return endpoint === 'companionSessions' ? { sessions: [] } : {}
  }
  const hook = () => useCompanion({
    runtime, call, t: (key: string) => key, screen: { ...screen, detail: { book: { id: 'book-a', title: '旧书' }, toc: [], progress: null } },
    workspaceId: 'w1', workspaceLanguage: 'zh' as const, activeSessionId: options.activeSessionId ?? null, nativeMode: false,
    rememberSession: (bookId: string, sessionId: string) => { remembered.push(`${bookId}:${sessionId}`) }, forgetSession: () => {},
  })
  return { harness, hook, rpc, remembered, prompts }
}

/** BUG-331：条件解绑只在映射仍是预期会话时生效，不得误删期间新选的会话与其上下文。 */
test('conditional_unbind_keeps_the_new_mapping', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-binding-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-b': { sessionId: 's2', updatedAt: 2 } })
  const readings = new Map<string, any>([
    ['s2', { bookId: 'book-b', title: '新书', chapter: '新章', source: 'live', updatedAt: 2 }],
  ])
  const contexts = new Map<string, any>([['s2', { text: '新书上下文', updatedAt: 2, language: 'zh' }]])
  const service = hostService(data, readings, contexts)

  // 旧会话 s1 的确认迟到：该书此时已指向 s2。
  await service.setCompanionSession({ bookId: 'book-b', sessionId: null, expectedSessionId: 's1' })
  assert.equal((await loadSessions(data))['book-b']?.sessionId, 's2', '条件不符时保留新映射')
  assert.match(contexts.get('s2')?.text ?? '', /新书/, '条件不符时不释放新会话上下文')
  assert.equal(readings.get('s2')?.bookId, 'book-b')

  await service.setCompanionSession({ bookId: 'book-b', sessionId: null, expectedSessionId: 's2' })
  assert.equal((await loadSessions(data))['book-b'], undefined, '映射仍是该会话时才清除')
})

/** BUG-346：session RPC 已发出后发送流程新建并绑定，过期选择不得改写宿主映射。 */
test('stale_selection_does_not_commit_host_mapping_after_send_creates', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-binding-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const service = hostService(data, new Map(), new Map())
  const harness = companionHarness()
  const remembered: string[] = []
  const retained: string[] = []
  const prompts: string[] = []
  const rpc: Array<{ endpoint: string; payload: any }> = []
  const gate = deferred<unknown>()
  let gated = false
  const referenceOf = (sessionId: string) => sessionReference(() => { prompts.push(sessionId); return { ok: true } })
  const runtime = { sessions: {
    retain(sessionId: string) { retained.push(sessionId); return referenceOf(sessionId) }, create: async () => 's-new',
  } }
  const call = async (endpoint: string, payload: any) => {
    rpc.push({ endpoint, payload })
    if (endpoint === 'sessionAlive') return { sessionId: payload.sessionId, alive: true }
    if (endpoint === 'session') {
      // 卡住选择 s2 的 session RPC：发送流程先完成新建与绑定，过期请求随后才到达宿主。
      if (payload.sessionId === 's2' && !gated) { gated = true; await gate.promise }
      return service.setCompanionSession(payload)
    }
    if (endpoint === 'cleanupBlankSessions') return { count: 0 }
    if (endpoint === 'companionSessions') return { sessions: [] }
    return {}
  }
  const bookScreen: any = { ...screen, detail: { book: { id: 'book-a', title: '旧书' }, toc: [], progress: null } }
  const hook = () => useCompanion({
    runtime, call, t: (key: string) => key, screen: bookScreen, workspaceId: 'w1', workspaceLanguage: 'zh' as const,
    activeSessionId: null, nativeMode: false,
    rememberSession: (bookId: string, sessionId: string) => { remembered.push(`${bookId}:${sessionId}`) },
    forgetSession: () => {},
  })
  let model = harness.render(hook)
  model.setDraft('问题')
  const selecting = harness.render(hook).selectConversation('s2')
  await settle()
  const sending = harness.render(hook).send()
  await waitFor(() => remembered.length === 1)
  assert.deepEqual(remembered, ['book-a:s-new'], '发送流程先新建并绑定会话')
  assert.equal((await loadSessions(data))['book-a']?.sessionId, 's-new', '宿主映射先指向新会话')
  assert.equal(rpc.find(entry => entry.endpoint === 'session' && entry.payload?.sessionId === 's2')?.payload.expectedSessionId, null, '选择携带发起时的映射预期')
  gate.resolve({})
  assert.equal(await selecting, false, '过期选择静默作废')
  await sending
  await settle()
  assert.equal((await loadSessions(data))['book-a']?.sessionId, 's-new', '过期选择不得改写宿主映射')
  assert.deepEqual(remembered, ['book-a:s-new'], '过期选择不写本地映射')
  assert.equal(retained.includes('s2'), false, '过期选择不本地绑定')
  model = harness.render(hook)
  assert.equal(model.chatBinding?.sessionId, 's-new', 'UI 与宿主都保持发送创建的新会话')
  assert.equal(model.chatError, '')
  assert.deepEqual(prompts, ['s-new'], '问题发给发送创建的会话')
})

/** BUG-346：宿主返回 conflict 时选择不本地绑定、不写映射，静默失败。 */
test('conflicting_selection_is_not_bound_locally', async () => {
  const harness = companionHarness()
  const remembered: string[] = []
  const retained: string[] = []
  const call = async (endpoint: string, payload: any) => {
    if (endpoint === 'sessionAlive') return { sessionId: payload.sessionId, alive: true }
    if (endpoint === 'session') return { bookId: 'b1', sessionId: 's2', unboundBookIds: [], conflict: true }
    return { sessions: [] }
  }
  const runtime = { sessions: {
    retain(sessionId: string) { retained.push(sessionId); return {} }, create: async () => 's-new',
  } }
  const hook = () => useCompanion({
    runtime, call, t: (key: string) => key, screen, workspaceId: 'w1', workspaceLanguage: 'zh' as const,
    activeSessionId: null, nativeMode: false,
    rememberSession: (bookId: string, sessionId: string) => { remembered.push(`${bookId}:${sessionId}`) },
    forgetSession: () => {},
  })
  let model = harness.render(hook)
  assert.equal(await model.selectConversation('s2'), false)
  model = harness.render(hook)
  assert.deepEqual(remembered, [], '冲突时不写本地映射')
  assert.deepEqual(retained, [], '冲突时不本地绑定')
  assert.equal(model.chatBinding, null)
})

/** BUG-350：发送流程已提交 s-new 后，过期新建的 provisional 写入被 CAS 拒绝且不删除映射。 */
test('stale_creation_does_not_unbind_the_committed_mapping', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-binding-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const service = hostService(data, new Map(), new Map())
  const gate = deferred<unknown>()
  const race = hostRace(service, { gateProvisional: gate.promise })
  let model = race.harness.render(race.hook)
  const stale = model.ensureSession()
  await waitFor(() => race.rpc.some(entry => entry.endpoint === 'session' && entry.payload?.provisional))
  model.setDraft('问题')
  model = race.harness.render(race.hook)
  const sending = model.send()
  await waitFor(() => race.prompts.length === 1)
  assert.equal((await loadSessions(data))['book-a']?.sessionId, 's-new', '发送流程先提交新会话映射')
  gate.resolve({})
  await assert.rejects(stale, StaleSessionBinding)
  await sending
  assert.equal((await loadSessions(data))['book-a']?.sessionId, 's-new', '过期新建被拒后不改写映射')
  assert.deepEqual(unbindCalls(race), [], '过期新建不得解绑已提交的映射')
  model = race.harness.render(race.hook)
  assert.equal(model.chatBinding?.sessionId, 's-new', 'UI 保持发送创建的新会话')
})

/** BUG-350：选择 s2 先提交，迟到的新会话绑定不覆盖宿主映射且最终与 UI 一致。 */
test('late_creation_does_not_override_the_selected_session', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-binding-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const service = hostService(data, new Map(), new Map())
  const gate = deferred<unknown>()
  const race = hostRace(service, { gateProvisional: gate.promise })
  let model = race.harness.render(race.hook)
  model.setDraft('问题')
  model = race.harness.render(race.hook)
  const sending = model.send()
  await waitFor(() => race.rpc.some(entry => entry.endpoint === 'session' && entry.payload?.provisional))
  assert.equal(await race.harness.render(race.hook).selectConversation('s2'), true, '用户先选择并提交 s2')
  assert.equal((await loadSessions(data))['book-a']?.sessionId, 's2', '宿主映射先指向 s2')
  gate.resolve({})
  await sending
  assert.equal((await loadSessions(data))['book-a']?.sessionId, 's2', '迟到的 s-new 绑定不覆盖宿主映射')
  assert.deepEqual(race.remembered, ['book-a:s2'], '本地映射保持用户选择')
  assert.deepEqual(unbindCalls(race), [], '写入被拒时不得解绑')
  model = race.harness.render(race.hook)
  assert.equal(model.chatBinding?.sessionId, 's2', 'UI 与宿主映射一致')
})
