import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { bindRuntime } from '../src/client/runtime.ts'
import { companionSessionLocation, useCompanionSessions } from '../src/client/modules/companion/use-companion-sessions.ts'
import { guardDshNewSession } from '../src/client/modules/companion/new-session-guard.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

function sessionRecord(id: string, cwd: string, createdAt: number, extra: any = {}) {
  return { header: { id, cwd, createdAt, ...extra }, live: false, persisted: true }
}

function titled(id: string, title: string, updatedAt: number) {
  return {
    sessionId: id,
    status: 'fulfilled' as const,
    value: { session: { id }, title: { title, updatedAt, eventSeq: 1, messageSeqs: [], source: { kind: 'fallback' } } },
  }
}

test('companion_sessions_lists_workspace_sessions', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'second.txt'), '第一章 第二本\n\n第二本书。', 'utf8')
  const ctx = fakeContext({
    sessionQuery: {
      async listSessions() {
        return [sessionRecord('s1', library, 100), sessionRecord('s2', library, 200), sessionRecord('s3', library, 300),
          sessionRecord('s4', library, 400, { origin: 'subagent' }), sessionRecord('s5', library, 500)]
      },
      async readTitleSnapshots(ids: string[]) {
        return ids.map(id => id === 's5' ? { sessionId: id, status: 'fulfilled' as const, value: { session: { id } } }
          : titled(id, `对话 ${id}`, id === 's1' ? 110 : id === 's2' ? 210 : 310))
      },
    },
  })
  const api = createReaderApi({ ctx, dataDir: data })
  const state = await api.configureLibrary({ path: library })
  assert.equal(state.books.length, 2)
  const [first, second] = state.books
  ctx.workspaces[0].sessionIds.push('s1', 's2', 's3', 's4', 's5')
  ctx.archivedSessionIds.push('s3')

  await api.setCompanionSession({ bookId: first.id, sessionId: 's1' })
  await api.setCompanionSession({ bookId: second.id, sessionId: 's2' })

  const value = await api.companionSessions({ bookId: first.id })
  const rpc = await api.handleRpc('companionSessions', { bookId: first.id })
  assert.equal(rpc.ok, true)
  assert.equal(rpc.value.currentSessionId, 's1')
  assert.equal(value.currentSessionId, 's1')
  assert.deepEqual(value.sessions.map((session: any) => session.sessionId), ['s2', 's1'])
  assert.deepEqual(value.sessions[0], {
    sessionId: 's2',
    title: '对话 s2',
    updatedAt: 210,
    boundBookId: second.id,
    boundBookTitle: second.title,
  })
  assert.equal(value.sessions[1].boundBookId, first.id)
  assert.equal(value.sessions[1].title, '对话 s1')
})

test('companion_session_bind_moves_previous_book', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'second.txt'), '第一章 第二本\n\n第二本书。', 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const [first, second] = state.books

  const firstBind = await api.setCompanionSession({ bookId: first.id, sessionId: 'shared' })
  assert.deepEqual(firstBind.unboundBookIds, [])
  const secondBind = await api.setCompanionSession({ bookId: second.id, sessionId: 'shared' })
  assert.deepEqual(secondBind.unboundBookIds, [first.id])

  const after = await api.state()
  assert.equal(after.sessions[first.id], undefined)
  assert.equal(after.sessions[second.id]?.sessionId, 'shared')
})

test('companion_sessions_include_rewind_and_ordinary_forks', async t => {
  const { library, data } = await makeLibrary(t)
  const ctx = fakeContext({
    sessionQuery: {
      async listSessions() {
        return [sessionRecord('parent', library, 100), sessionRecord('rewind', library, 300, { origin: 'rewind', parentSession: 'parent' }),
          sessionRecord('fork', library, 200, { parentSession: 'parent' }), sessionRecord('side', library, 400, { origin: 'side', parentSession: 'parent' })]
      },
      async readTitleSnapshots(ids: string[]) { return ids.map(id => titled(id, `对话 ${id}`, 100)) },
    },
  })
  const api = createReaderApi({ ctx, dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const book = state.books[0]
  ctx.workspaces[0].sessionIds.push('parent', 'rewind', 'fork', 'side')
  const value = await api.companionSessions({ bookId: book.id })
  const ids = value.sessions.map((session: any) => session.sessionId)
  assert.ok(ids.includes('rewind'))
  assert.ok(ids.includes('fork'))
  assert.equal(ids.includes('side'), false)
})

test('companion_sessions_ignore_unattached_library_sessions', async t => {
  const { library, data } = await makeLibrary(t)
  const ctx = fakeContext({
    sessionQuery: {
      async listSessions() { return [sessionRecord('attached', library, 100), sessionRecord('detached', library, 200)] },
      async readTitleSnapshots(ids: string[]) { return ids.map(id => titled(id, `对话 ${id}`, id === 'attached' ? 110 : 210)) },
    },
  })
  const api = createReaderApi({ ctx, dataDir: data })
  const state = await api.configureLibrary({ path: library })
  ctx.workspaces[0].sessionIds.push('attached')
  const value = await api.companionSessions({ bookId: state.books[0].id })
  assert.deepEqual(value.sessions.map((session: any) => session.sessionId), ['attached'])
})

test('companion_sessions_create_in_library_workspace', () => {
  assert.deepEqual(companionSessionLocation('w1'), { workspaceId: 'w1' })
  assert.equal(companionSessionLocation(null), null)
})

test('cleanup_blank_companion_sessions_archives_and_unbinds', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'second.txt'), '第一章 第二本\n\n第二本书。', 'utf8')
  await writeFile(join(library, 'third.txt'), '第一章 第三本\n\n第三本书。', 'utf8')
  const ctx = fakeContext({
    sessionQuery: {
      async readSession(sessionId: string) {
        return { events: sessionId === 'blank' ? [] : [{ type: 'turn/start' }] }
      },
    },
  })
  const api = createReaderApi({ ctx, dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const demo = state.books.find(book => book.title === 'demo')!
  const second = state.books.find(book => book.title === 'second')!
  const third = state.books.find(book => book.title === 'third')!
  await api.setCompanionSession({ bookId: demo.id, sessionId: 'blank' })
  await api.setCompanionSession({ bookId: second.id, sessionId: 'live' })
  await api.setCompanionSession({ bookId: third.id, sessionId: 'keep' })

  const result = await api.cleanupBlankCompanionSessions()
  assert.deepEqual(result, { count: 1 })
  assert.deepEqual(ctx.archivedSessionIds, ['blank'])
  const after = await api.state()
  assert.equal(after.sessions[demo.id], undefined)
  assert.equal(after.sessions[second.id]?.sessionId, 'live')
  assert.equal(after.sessions[third.id]?.sessionId, 'keep')
})

test('provisional_session_is_hidden_and_promoted_on_first_turn', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'second.txt'), '第一章 第二本\n\n第二本书。', 'utf8')
  const ctx = fakeContext({
    sessionQuery: {
      async listSessions() {
        return [
          sessionRecord('s1', library, 100),
          sessionRecord('s2', library, 200),
        ]
      },
      async readTitleSnapshots(ids: string[]) { return ids.map(id => titled(id, `对话 ${id}`, 100)) },
    },
  })
  const api = createReaderApi({ ctx, dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const [first, second] = state.books
  ctx.workspaces[0].sessionIds.push('s1', 's2')
  await api.setCompanionSession({ bookId: first.id, sessionId: 's1', provisional: true })
  await api.setCompanionSession({ bookId: second.id, sessionId: 's2' })

  const before = await api.companionSessions({ bookId: first.id })
  assert.equal(before.currentSessionId, null)
  assert.deepEqual(before.sessions.map((session: any) => session.sessionId), ['s2'])

  await api.markCompanionSessionStarted('s1')
  const after = await api.companionSessions({ bookId: first.id })
  assert.equal(after.currentSessionId, 's1')
  assert.ok(after.sessions.some(session => session.sessionId === 's1'))
  assert.equal((await api.state()).sessions[first.id]?.provisional, undefined)
})

function waitFor(check: () => boolean): Promise<void> {
  return new Promise(resolve => {
    let attempts = 0
    const tick = () => {
      if (check() || attempts++ > 50) resolve()
      else setTimeout(tick, 1)
    }
    tick()
  })
}

/** 最小 React harness：驱动 useCompanionSessions 的 state、ref、effect 与后台 gate。 */
function clientHarness() {
  const states: any[] = []
  const refs: any[] = []
  const slots: any[] = []
  const frames = new Map<number, () => void>()
  let frameId = 0
  let hookIndex = 0
  let effectIndex = 0
  let pending: number[] = []
  ;(globalThis as any).window = { setTimeout: () => 0, clearTimeout: () => {} }
  ;(globalThis as any).requestAnimationFrame = (run: () => void) => { frameId += 1; frames.set(frameId, run); return frameId }
  ;(globalThis as any).document = { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} }
  ;(globalThis as any).cancelAnimationFrame = (id: number) => { frames.delete(id) }
  const React = {
    createElement: (type: any, props: any, ...children: any[]) => ({ type, props: props ?? {}, children }),
    useRef: (initial: any) => { const index = hookIndex++; refs[index] ??= { current: initial }; return refs[index] },
    useState: (initial: any) => { const index = hookIndex++; if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial; return [states[index], (value: any) => { states[index] = typeof value === 'function' ? value(states[index]) : value }] },
    useCallback: (callback: any) => callback,
    useMemo: (factory: any) => factory(),
    useEffect(run: () => void | (() => void), deps?: readonly unknown[]) {
      const index = effectIndex++
      const previous = slots[index]
      const changed = !previous?.mounted || !deps || !previous.deps || deps.length !== previous.deps.length
        || deps.some((value, position) => !Object.is(value, previous.deps[position]))
      slots[index] = { deps, run, cleanup: previous?.cleanup, mounted: previous?.mounted ?? false }
      if (changed) pending.push(index)
    },
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    throw new Error(`unexpected require: ${name}`)
  })
  return {
    render<T>(hook: () => T): T { hookIndex = 0; effectIndex = 0; pending = []; return hook() },
    flush() {
      for (const index of pending.splice(0)) {
        const slot = slots[index]
        slot.cleanup?.()
        const cleanup = slot.run()
        slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined
        slot.mounted = true
      }
    },
    openGate() {
      for (let step = 0; step < 2; step += 1) {
        const entry = frames.entries().next().value
        assert.ok(entry, '没有待触发的帧')
        frames.delete(entry[0])
        entry[1]()
      }
    },
  }
}

const settleClient = () => new Promise(resolve => setImmediate(resolve))

function sessionsHook(options: any) {
  return useCompanionSessions({
    runtime: {}, t: (key: string) => key, workspaceId: 'w1', workspaceLanguage: 'zh', activeSessionId: null, boundSessionId: null,
    bindingToken: () => ({ epoch: 0, sessionId: null, bookId: null }), bindSession: () => null, rememberSession: () => {}, forgetSession: () => {}, newConversation: false,
    startNewConversation: () => {}, clearNewConversation: () => {}, setChatOpen: () => {}, setChatTab: () => {},
    setDraft: () => {}, setChatError: () => {}, ...options,
  })
}

test('companion_sessions_clear_on_book_switch_and_failed_refresh', async () => {
  const harness = clientHarness()
  const calls: string[] = []
  let bookId = 'b1'
  let failing = false
  const call = async (endpoint: string, payload: any) => {
    calls.push(`${endpoint}:${payload?.bookId ?? ''}`)
    if (failing) throw new Error('boom')
    return { sessions: [{ sessionId: `s-${payload?.bookId}`, title: '对话', updatedAt: 1, boundBookId: payload?.bookId, boundBookTitle: payload?.bookId }] }
  }
  const hook = () => sessionsHook({ screen: { kind: 'book', detail: { book: { id: bookId, title: bookId } } }, call, chatOpen: true })
  harness.render(hook)
  harness.flush()
  await settleClient()
  harness.openGate()
  let model = harness.render(hook)
  harness.flush()
  await settleClient()
  model = harness.render(hook)
  assert.deepEqual(model.conversations.map((session: any) => session.sessionId), ['s-b1'])
  bookId = 'b2'
  model = harness.render(hook)
  harness.flush()
  await settleClient()
  model = harness.render(hook)
  assert.deepEqual(model.conversations, [], '切书后 gate 未放行也要清空旧会话')
  assert.deepEqual(calls, ['companionSessions:b1'], '放行前不请求新书')
  harness.openGate()
  model = harness.render(hook)
  harness.flush()
  await settleClient()
  model = harness.render(hook)
  assert.deepEqual(model.conversations.map((session: any) => session.sessionId), ['s-b2'])

  failing = true
  await model.refreshConversations('b2')
  model = harness.render(hook)
  assert.deepEqual(model.conversations, [], '刷新失败清空旧列表')
  assert.match(model.conversationsError, /companionSessionsFailed/)
})
test('select_conversation_writes_mapping_only_after_bind_succeeds', async () => {
  const harness = clientHarness()
  const events: string[] = []
  let bindResult: any = null
  const call = async (endpoint: string) => {
    events.push(endpoint)
    if (endpoint === 'sessionAlive') return { alive: true }
    if (endpoint === 'session') return { bookId: 'b1', sessionId: 's2', unboundBookIds: ['b0'] }
    return { sessions: [] }
  }
  const hook = () => sessionsHook({
    screen: { kind: 'book', detail: { book: { id: 'b1', title: '书' } } }, call, chatOpen: false,
    bindSession: (sessionId: string) => { events.push(`bind:${sessionId}`); return bindResult },
    rememberSession: (bookId: string, sessionId: string) => { events.push(`remember:${bookId}:${sessionId}`) },
    forgetSession: (bookId: string) => { events.push(`forget:${bookId}`) },
  })
  let model = harness.render(hook)
  assert.equal(await model.selectConversation('s2'), false)
  model = harness.render(hook)
  assert.deepEqual(events, ['sessionAlive', 'session', 'bind:s2'])
  assert.match(model.conversationsError, /companionSessionFailed/)
  bindResult = {}
  events.length = 0
  model = harness.render(hook)
  assert.equal(await model.selectConversation('s2'), true)
  assert.deepEqual(events, ['sessionAlive', 'session', 'bind:s2', 'forget:b0', 'remember:b1:s2', 'companionSessions'])
})

test('select_conversation_uses_current_book_binding_when_failing', async () => {
  const harness = clientHarness()
  let bookId = 'b1'
  const call = async (endpoint: string) => {
    if (endpoint === 'sessionAlive') return { alive: true }
    if (endpoint === 'session') return { bookId, sessionId: 'selected', unboundBookIds: [] }
    return { sessions: [] }
  }
  const hook = () => sessionsHook({
    screen: { kind: 'book', detail: { book: { id: bookId, title: bookId } } }, call,
    bindingToken: () => ({ epoch: 0, sessionId: null, bookId }), t: (key: string) => key,
    bindSession: () => { throw new Error('暂不可写') },
  })
  let model = harness.render(hook)
  assert.equal(await model.selectConversation('selected'), false)
  model = harness.render(hook)
  assert.equal(model.bindingBusy, false)
  assert.match(model.conversationsError, /companionSessionFailed/)
})

test('dsh_new_session_guard_discards_blank_books_and_leaves_ordinary_open_alone', async () => {
  const calls: string[] = []
  const workspace: any = {
    startSession() {
      void workspace.openWorkspace('w1')
    },
    async openWorkspace() { calls.push('open') },
  }
  const restore = guardDshNewSession({ uiWorkspace: workspace }, async (endpoint: string) => {
    calls.push(endpoint)
    return {}
  })
  try {
    await workspace.openWorkspace('w1')
    assert.deepEqual(calls, ['open'])
    workspace.startSession()
    await waitFor(() => calls.includes('open') && calls.length === 3)
    assert.deepEqual(calls, ['open', 'cleanupBlankSessions', 'open'])
  } finally {
    restore()
  }
})

/** BUG-351：CAS 冲突返回宿主实际映射，客户端对账后再次选择能成功。 */
test('conflict_reconciles_mapping_and_retry_select_succeeds', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const book = (await api.configureLibrary({ path: library })).books[0]
  await api.setCompanionSession({ bookId: book.id, sessionId: 's2' })
  const harness = clientHarness()
  let bound: string | null = 's1'
  const call = async (endpoint: string, payload: any) => endpoint === 'sessionAlive' ? { alive: true } : (await api.handleRpc(endpoint, payload)).value
  const hook = () => sessionsHook({
    screen: { kind: 'book', detail: { book: { id: book.id, title: book.title } } }, call, chatOpen: false, boundSessionId: bound,
    bindSession: (id: string | null) => { bound = id; return {} },
    rememberSession: (_: string, id: string) => { bound = id }, forgetSession: () => { bound = null },
  })
  let model = harness.render(hook)
  assert.equal(await model.selectConversation('s3'), false, '过期预期被宿主拒绝')
  assert.equal(bound, 's2', '冲突后按宿主实际映射同步本地预期')
  model = harness.render(hook)
  assert.equal(await model.selectConversation('s3'), true, '对账后再次选择成功')
  assert.equal((await api.state()).sessions[book.id]?.sessionId, 's3', '宿主映射更新为重试结果')
})
