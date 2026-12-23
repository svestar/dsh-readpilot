import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { useCompanion } from '../src/client/modules/companion/use-companion.ts'
import { StaleSessionBinding } from '../src/client/modules/companion/session-recovery.ts'
import { createCompanionService } from '../src/host/modules/companion/service.ts'
import { loadSessions, saveSessions } from '../src/host/modules/companion/session-store.ts'
import { companionHarness } from './support/companion-harness.ts'
import { createHarness, installGlobals } from './support/hook-harness.ts'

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
  detail: { book: { id: 'book-a', title: '旧书' }, toc: [], progress: null },
  content: { chapterId: 'c001', title: '第一章', blocks: [] },
}

function hostService(dataDir: string, readings: Map<string, any>, contexts: Map<string, any>, ctx?: any) {
  return createCompanionService({
    dataDir,
    ctx,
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

/** BUG-352：过期新建恢复时用户已切到新书，不得把新书当前会话写到旧书。 */
test('stale_creation_after_book_switch_keeps_the_new_book_session', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-binding-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-b': { sessionId: 's3', updatedAt: 2 } })
  const readings = new Map<string, any>([
    ['s3', { bookId: 'book-b', title: '新书', chapter: '新章', source: 'live', updatedAt: 2 }],
  ])
  const contexts = new Map<string, any>([['s3', { text: '新书上下文', updatedAt: 2, language: 'zh' }]])
  const service = hostService(data, readings, contexts)
  const harness = companionHarness()
  const rpc: Array<{ endpoint: string; payload: any }> = []
  const gate = deferred<unknown>()
  let gated = false
  let activeBook = 'book-a'
  const runtime = { sessions: {
    retain() { return sessionReference() },
    create: async () => 's-new',
  } }
  const call = async (endpoint: string, payload: any) => {
    rpc.push({ endpoint, payload })
    if (endpoint === 'sessionAlive') return { sessionId: payload.sessionId, alive: true }
    if (endpoint === 'session') {
      if (payload.provisional && !gated) { gated = true; await gate.promise }
      return service.setCompanionSession(payload)
    }
    return endpoint === 'companionSessions' ? { sessions: [] } : {}
  }
  const hook = () => useCompanion({
    runtime, call, t: (key: string) => key,
    screen: { ...screen, detail: { book: { id: activeBook, title: activeBook === 'book-a' ? '旧书' : '新书' }, toc: [], progress: null } },
    workspaceId: 'w1', workspaceLanguage: 'zh' as const,
    activeSessionId: activeBook === 'book-b' ? 's3' : null, nativeMode: false,
    rememberSession: () => {}, forgetSession: () => {},
  })
  const stale = harness.render(hook).ensureSession()
  await waitFor(() => rpc.some(entry => entry.endpoint === 'session' && entry.payload?.provisional))
  activeBook = 'book-b'
  harness.render(hook)
  gate.resolve({})
  await assert.rejects(stale, StaleSessionBinding)
  await settle()
  const sessions = await loadSessions(data)
  assert.equal(sessions['book-b']?.sessionId, 's3', '新书映射保持 s3')
  assert.equal(sessions['book-a'], undefined, '旧书只撤回本次暂占的映射')
  assert.equal(
    rpc.some(entry => entry.endpoint === 'session' && entry.payload?.bookId === 'book-a' && entry.payload?.sessionId === 's3'),
    false,
    '不得把新书当前会话写到旧书',
  )
  assert.equal(readings.get('s3')?.bookId, 'book-b', '新书会话归属不变')
  assert.match(contexts.get('s3')?.text ?? '', /新书/, '新书上下文不被错绑')
})

/** BUG-353：清理旧空白映射后 provisional 冲突按实际映射重试，连续两次发送不泄漏新会话。 */
test('new_conversation_reconciles_stale_blank_mapping_without_leaking_sessions', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-binding-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-a': { sessionId: 's1', updatedAt: 1 } })
  const ctx = {
    get(name: string) {
      if (name === 'sessionQuery') return { async readSession() { return { events: [] } } }
      if (name === 'workspaceRegistry') return { async archiveSession() {} }
      return undefined
    },
  }
  const service = hostService(data, new Map(), new Map(), ctx)
  const harness = companionHarness()
  const rpc: Array<{ endpoint: string; payload: any }> = []
  const remembered: string[] = []
  const forgotten: string[] = []
  const prompts: string[] = []
  const created: string[] = []
  const runtime = { sessions: {
    retain(sessionId: string) { return sessionReference(() => { prompts.push(sessionId); return { ok: true } }) },
    create: async () => { const id = `s-new-${created.length + 1}`; created.push(id); return id },
  } }
  const call = async (endpoint: string, payload: any) => {
    rpc.push({ endpoint, payload })
    if (endpoint === 'sessionAlive') return { sessionId: payload.sessionId, alive: true }
    if (endpoint === 'session') return service.setCompanionSession(payload)
    if (endpoint === 'cleanupBlankSessions') return service.cleanupBlankSessions()
    return endpoint === 'companionSessions' ? { sessions: [] } : {}
  }
  const hook = () => useCompanion({
    runtime, call, t: (key: string) => key, screen, workspaceId: 'w1', workspaceLanguage: 'zh' as const,
    activeSessionId: 's1', nativeMode: false,
    rememberSession: (bookId: string, sessionId: string) => { remembered.push(`${bookId}:${sessionId}`) },
    forgetSession: (bookId: string) => { forgotten.push(bookId) },
  })
  let model = harness.render(hook)
  assert.equal(await model.createConversation(), true)
  model = harness.render(hook)
  model.setDraft('第一问')
  await harness.render(hook).send()
  await settle()
  assert.deepEqual(created, ['s-new-1'], '冲突重试复用本次新建会话')
  assert.deepEqual(forgotten, [], '成功前不提前清除本地绑定，避免触发 effect release')
  assert.deepEqual(remembered, ['book-a:s-new-1'], '提交后记录新会话')
  assert.deepEqual(prompts, ['s-new-1'], '第一问发给新会话')
  assert.deepEqual(
    rpc.filter(entry => entry.endpoint === 'session' && entry.payload?.provisional).map(entry => entry.payload.expectedSessionId),
    ['s1', null],
    '首次冲突后以宿主实际映射为空重试条件写',
  )
  model = harness.render(hook)
  model.setDraft('第二问')
  await harness.render(hook).send()
  await settle()
  assert.deepEqual(created, ['s-new-1'], '第二次发送复用已绑定会话，不再新建')
  assert.deepEqual(prompts, ['s-new-1', 's-new-1'], '第二次发送仍发给同一会话')
  assert.equal((await loadSessions(data))['book-a']?.sessionId, 's-new-1')
})

/** BUG-360：冲突重试遇到非空 currentSessionId 时，不提前 remember 触发 effect 重新绑定。 */
test('conflict_retry_does_not_trigger_bind_effect_for_non_empty_mapping', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-binding-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-a': { sessionId: 's1', updatedAt: 1 } })
  const service = hostService(data, new Map(), new Map())
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  const prompts: string[] = []
  const created: string[] = []
  const retained: string[] = []
  let activeSessionId: string | null = null
  const runtime = { sessions: {
    retain(sessionId: string) { retained.push(sessionId); return sessionReference(() => { prompts.push(sessionId); return { ok: true } }) },
    create: async () => { created.push('s-new'); return 's-new' },
  } }
  const call = async (endpoint: string, payload: any) => {
    if (endpoint === 'sessionAlive') return { sessionId: payload.sessionId, alive: true }
    if (endpoint === 'session') return service.setCompanionSession(payload)
    if (endpoint === 'cleanupBlankSessions') return { count: 0 }
    if (endpoint === 'companionPolicy') return {}
    return endpoint === 'companionSessions' ? { sessions: [] } : {}
  }
  let model: any
  const rerender = () => { model = harness.mount(useHook) }
  const useHook = () => useCompanion({
    runtime, call, t: (key: string) => key, screen, workspaceId: 'w1', workspaceLanguage: 'zh' as const,
    activeSessionId, nativeMode: false,
    rememberSession: (_bookId: string, sessionId: string) => { activeSessionId = sessionId; rerender() },
    forgetSession: () => { activeSessionId = null; rerender() },
  })
  model = harness.mount(useHook)
  model.setDraft('问题')
  rerender()
  await model.send()
  await settle()
  assert.deepEqual(created, ['s-new'])
  assert.deepEqual(prompts, ['s-new'], '首次发送成功生效')
  assert.equal((await loadSessions(data))['book-a']?.sessionId, 's-new', '宿主映射改为 s-new 而不是恢复 s1')
  assert.equal(activeSessionId, 's-new')
  assert.equal(retained.includes('s1'), false, '对账未提前绑定旧映射 s1')
  rerender()
  assert.equal(model.chatBinding?.sessionId, 's-new')
})

/** BUG-365：冲突重试的第二次条件写被拒绝时，仍按已知宿主实际映射对账，避免下一次发送覆盖。 */
test('conflict_retry_rejection_reconciles_host', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-binding-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-a': { sessionId: 's1', updatedAt: 1 } })
  const service = hostService(data, new Map(), new Map())
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  const prompts: string[] = []
  const created: string[] = []
  const remembered: string[] = []
  let activeSessionId: string | null = null
  let provisionalCalls = 0
  const runtime = { sessions: {
    retain(sessionId: string) { return sessionReference(() => { prompts.push(sessionId); return { ok: true } }) },
    create: async () => { const id = `s-new-${created.length + 1}`; created.push(id); return id },
  } }
  const call = async (endpoint: string, payload: any) => {
    if (endpoint === 'sessionAlive') return { sessionId: payload.sessionId, alive: true }
    if (endpoint === 'session') {
      if (payload.provisional) {
        provisionalCalls += 1
        if (provisionalCalls === 2) throw new Error('session write failed')
      }
      return service.setCompanionSession(payload)
    }
    if (endpoint === 'cleanupBlankSessions') return { count: 0 }
    if (endpoint === 'companionPolicy') return {}
    return endpoint === 'companionSessions' ? { sessions: [] } : {}
  }
  let model: any
  const rerender = () => { model = harness.mount(useHook) }
  const useHook = () => useCompanion({
    runtime, call, t: (key: string) => key, screen, workspaceId: 'w1', workspaceLanguage: 'zh' as const,
    activeSessionId, nativeMode: false,
    rememberSession: (bookId: string, sessionId: string) => {
      remembered.push(`${bookId}:${sessionId}`)
      activeSessionId = sessionId
    },
    forgetSession: () => { activeSessionId = null },
  })
  model = harness.mount(useHook)
  model.setDraft('第一问')
  rerender()
  await model.send()
  await settle()
  assert.deepEqual(created, ['s-new-1'], '只创建一次待重试的会话')
  assert.deepEqual(remembered, ['book-a:s1'], '第二次写失败仍按已知宿主实际映射对账')
  assert.deepEqual(prompts, [], '提交失败不发送问题')
  model.setDraft('第二问')
  rerender()
  await model.send()
  await settle()
  assert.deepEqual(created, ['s-new-1'], '对账后下一次发送复用 s1，不再新建覆盖映射')
  assert.deepEqual(prompts, ['s1'], '第二次发送发给宿主实际映射的会话')
  assert.equal((await loadSessions(data))['book-a']?.sessionId, 's1', '宿主映射保持 s1')
})

/** BUG-355：对账 forget 触发的真实 hook effect 不得打断重试，首次发送应成功且不泄漏会话。 */
test('reconcile_survives_snapshot_release_effect_during_retry', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-binding-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-a': { sessionId: 's1', updatedAt: 1 } })
  const ctx = {
    get(name: string) {
      if (name === 'sessionQuery') return { async readSession() { return { events: [] } } }
      if (name === 'workspaceRegistry') return { async archiveSession() {} }
      return undefined
    },
  }
  const service = hostService(data, new Map(), new Map(), ctx)
  const harness = createHarness()
  const globals = installGlobals()
  t.after(() => { harness.cleanup(); globals.restore() })
  const prompts: string[] = []
  const created: string[] = []
  let activeSessionId: string | null = 's1'
  const runtime = { sessions: {
    retain(sessionId: string) { return sessionReference(() => { prompts.push(sessionId); return { ok: true } }) },
    create: async () => { created.push('s-new'); return 's-new' },
  } }
  const call = async (endpoint: string, payload: any) => {
    if (endpoint === 'sessionAlive') return { sessionId: payload.sessionId, alive: true }
    if (endpoint === 'session') return service.setCompanionSession(payload)
    if (endpoint === 'cleanupBlankSessions') return service.cleanupBlankSessions()
    if (endpoint === 'companionPolicy') return {}
    return endpoint === 'companionSessions' ? { sessions: [] } : {}
  }
  let model: any
  const rerender = () => { model = harness.mount(useHook) }
  const useHook = () => useCompanion({
    runtime, call, t: (key: string) => key, screen, workspaceId: 'w1', workspaceLanguage: 'zh' as const,
    activeSessionId, nativeMode: false,
    rememberSession: (_bookId: string, sessionId: string) => { activeSessionId = sessionId; rerender() },
    forgetSession: () => { activeSessionId = null; rerender() },
  })
  model = harness.mount(useHook)
  assert.equal(await model.createConversation(), true)
  rerender()
  model.setDraft('问题')
  rerender()
  await model.send()
  await settle()
  assert.deepEqual(created, ['s-new'], '只创建一个会话，不泄漏空白会话')
  assert.deepEqual(prompts, ['s-new'], '首次发送成功发给新会话')
  assert.equal((await loadSessions(data))['book-a']?.sessionId, 's-new', '宿主映射保持新会话而不是写回旧 s1')
  rerender()
  assert.equal(model.chatBinding?.sessionId, 's-new')
  assert.equal(model.chatError, '')
})
