import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { documentVisible, useBackgroundGate } from '../src/client/modules/companion/background-gate.ts'
import { pollDelay, useIdlePoll } from '../src/client/modules/companion/idle-poll.ts'
import { useCompanionSessions } from '../src/client/modules/companion/use-companion-sessions.ts'
import { useMemory } from '../src/client/modules/companion/use-memory.ts'
import { useRole } from '../src/client/modules/companion/use-role.ts'
import { useActionReceipts } from '../src/client/modules/reader/use-action-receipts.ts'
import { useReaderSync } from '../src/client/modules/reader/use-reader-sync.ts'
import type { CallRpc, Screen, TextFn } from '../src/client/lib/types.ts'
interface EffectSlot {
  deps?: readonly unknown[]
  run: () => void | (() => void)
  cleanup?: () => void
  mounted: boolean
}
/** 最小 React harness：state、ref 与按依赖重跑的 effect，另加可控的 window/document。 */
function createHarness() {
  const states: any[] = []
  const refs: any[] = []
  const slots: EffectSlot[] = []
  const timers: Array<{ run: () => void; ms: number }> = []
  const frames: Array<() => void> = []
  const listeners: Array<() => void> = []
  let hookIndex = 0
  let effectIndex = 0
  let pending: number[] = []
  const doc = {
    visibilityState: 'visible',
    addEventListener(type: string, listener: () => void) {
      if (type === 'visibilitychange') listeners.push(listener)
    },
    removeEventListener(type: string, listener: () => void) {
      if (type !== 'visibilitychange') return
      const index = listeners.indexOf(listener)
      if (index >= 0) listeners.splice(index, 1)
    },
  }
  ;(globalThis as any).window = {
    setTimeout: (run: () => void, ms: number) => { timers.push({ run, ms }); return timers.length },
    clearTimeout: (id: number) => { if (id > 0) timers[id - 1] = { run: () => {}, ms: 0 } },
    addEventListener() {}, removeEventListener() {},
  }
  ;(globalThis as any).requestAnimationFrame = (callback: () => void) => { frames.push(callback); return frames.length }
  ;(globalThis as any).cancelAnimationFrame = (id: number) => { if (id > 0) frames[id - 1] = () => {} }
  ;(globalThis as any).document = doc
  const React = {
    createElement: (type: any, props: any, ...children: any[]) => ({ type, props: props ?? {}, children }),
    useRef(initial: any) {
      const index = hookIndex++
      refs[index] ??= { current: initial }
      return refs[index]
    },
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
      return [states[index], (value: any) => {
        states[index] = typeof value === 'function' ? value(states[index]) : value
      }]
    },
    useCallback: (callback: any) => callback,
    useMemo: (factory: any) => factory(),
    useSyncExternalStore: (_subscribe: any, getSnapshot: any) => getSnapshot(),
    useEffect(run: () => void | (() => void), deps?: readonly unknown[]) {
      const index = effectIndex++
      const previous = slots[index]
      const changed = !previous?.mounted || !deps || !previous.deps
        || deps.length !== previous.deps.length
        || deps.some((value, position) => !Object.is(value, previous.deps![position]))
      if (changed) pending.push(index)
      slots[index] = { deps, run, cleanup: previous?.cleanup, mounted: previous?.mounted ?? false }
    },
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    throw new Error(`unexpected require: ${name}`)
  })
  return {
    timers,
    render<T>(hook: () => T): T {
      hookIndex = 0
      effectIndex = 0
      pending = []
      return hook()
    },
    /** 跑新增或依赖变化的 effect：先清理旧实例再执行。 */
    flush() {
      const queue = pending
      pending = []
      for (const index of queue) {
        const slot = slots[index]
        slot.cleanup?.()
        const cleanup = slot.run()
        slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined
        slot.mounted = true
      }
    },
    setVisibility(state: 'visible' | 'hidden') {
      doc.visibilityState = state
      for (const listener of [...listeners]) listener()
    },
    lastTimerMs(): number {
      return timers.length > 0 ? timers[timers.length - 1].ms : -1
    },
    nextTimer() {
      const timer = timers.pop()
      assert.ok(timer, '没有待触发的定时器')
      timer.run()
    },
    nextFrame() {
      const frame = frames.shift()
      assert.ok(frame, '没有待触发的帧')
      frame()
    },
  }
}
/** 让 hook 里的 await 走完。 */
const settle = () => new Promise(resolve => setImmediate(resolve))
test('poll_delay_doubles_until_the_idle_cap', () => {
  assert.equal(pollDelay(2000, 0, 10_000), 2000)
  assert.equal(pollDelay(2000, 1, 10_000), 4000)
  assert.equal(pollDelay(2000, 2, 10_000), 8000)
  assert.equal(pollDelay(2000, 3, 10_000), 10_000)
  assert.equal(pollDelay(2000, 12, 10_000), 10_000)
})
test('document_visible_follows_the_visibility_state', () => {
  const previous = (globalThis as any).document
  try {
    delete (globalThis as any).document
    assert.equal(documentVisible(), true)
    ;(globalThis as any).document = { visibilityState: 'hidden' }
    assert.equal(documentVisible(), false)
    ;(globalThis as any).document = { visibilityState: 'visible' }
    assert.equal(documentVisible(), true)
  } finally {
    if (previous === undefined) delete (globalThis as any).document
    else (globalThis as any).document = previous
  }
})
test('background_gate_opens_after_first_paint_and_follows_visibility', () => {
  const harness = createHarness()
  const hook = () => useBackgroundGate('book-1')
  assert.equal(harness.render(hook), false)
  harness.flush()
  assert.equal(harness.render(hook), false)
  harness.nextFrame()
  assert.equal(harness.render(hook), false)
  harness.nextFrame()
  assert.equal(harness.render(hook), true)
  harness.setVisibility('hidden')
  assert.equal(harness.render(hook), false)
  harness.setVisibility('visible')
  assert.equal(harness.render(hook), true)
})
test('background_gate_falls_back_to_a_timer_without_frames', () => {
  const harness = createHarness()
  const hook = () => useBackgroundGate('book-1')
  harness.render(hook)
  harness.flush()
  assert.ok(harness.timers[0].ms > 0)
  harness.timers[0].run()
  assert.equal(harness.render(hook), true)
})
test('idle_poll_catches_up_on_activation_and_slows_when_nothing_changes', async () => {
  const harness = createHarness()
  const ticks: number[] = []
  let changed = false
  let active = false
  const hook = () => useIdlePoll({
    active,
    baseMs: 2000,
    idleCapMs: 10_000,
    // 首次观测算作有变化，之后按 changed 决定是否回到基础间隔。
    tick: async () => { ticks.push(ticks.length); return changed || ticks.length === 1 },
  })
  harness.render(hook)
  harness.flush()
  await settle()
  assert.deepEqual(ticks, [])
  active = true
  harness.render(hook)
  harness.flush()
  await settle()
  assert.deepEqual(ticks, [0])
  assert.equal(harness.lastTimerMs(), 2000)
  harness.nextTimer()
  await settle()
  assert.deepEqual(ticks, [0, 1])
  assert.equal(harness.lastTimerMs(), 4000)
  harness.nextTimer()
  await settle()
  assert.equal(harness.lastTimerMs(), 8000)
  harness.nextTimer()
  await settle()
  assert.equal(harness.lastTimerMs(), 10_000)
  changed = true
  harness.nextTimer()
  await settle()
  assert.equal(harness.lastTimerMs(), 2000)
  active = false
  harness.render(hook)
  harness.flush()
  const before = ticks.length
  harness.nextTimer()
  await settle()
  assert.equal(ticks.length, before)
})
test('companion_sessions_load_only_after_the_gate_opens', async () => {
  const harness = createHarness()
  const calls: string[] = []
  const screen = { kind: 'book', detail: { book: { id: 'b1', title: '书' } } } as unknown as Screen
  const hook = () => useCompanionSessions({
    runtime: {},
    call: async (endpoint: string) => {
      calls.push(endpoint)
      return { sessions: [{ sessionId: 's1', title: '对话', updatedAt: 1, boundBookId: 'b1', boundBookTitle: '书' }] }
    },
    t: key => key,
    screen,
    workspaceId: 'w1',
    workspaceLanguage: 'zh',
    activeSessionId: null,
    boundSessionId: null,
    bindingToken: () => ({ epoch: 0, sessionId: null, bookId: 'b1' }),
    chatOpen: true,
    bindSession: () => null,
    rememberSession: () => {},
    forgetSession: () => {},
    newConversation: false,
    startNewConversation: () => {},
    clearNewConversation: () => {},
    setChatOpen: () => {},
    setChatTab: () => {},
    setDraft: () => {},
    setChatError: () => {},
  })
  let model = harness.render(hook)
  harness.flush()
  await settle()
  assert.equal(calls.length, 0)
  assert.equal(model.conversations.length, 0)
  harness.nextFrame()
  harness.nextFrame()
  model = harness.render(hook)
  harness.flush()
  await settle()
  assert.deepEqual(calls, ['companionSessions'])
  model = harness.render(hook)
  assert.deepEqual(model.conversations.map(session => session.sessionId), ['s1'])
})
test('companion_new_conversation_is_a_local_draft', async () => {
  const harness = createHarness()
  const calls: string[] = []
  let started = 0
  const screen = { kind: 'book', detail: { book: { id: 'b1', title: '书' } } } as unknown as Screen
  const hook = () => useCompanionSessions({
    runtime: {},
    call: async (endpoint: string) => {
      calls.push(endpoint)
      return {}
    },
    t: key => key,
    screen,
    workspaceId: 'w1',
    workspaceLanguage: 'zh',
    activeSessionId: 's1',
    boundSessionId: 's1',
    bindingToken: () => ({ epoch: 0, sessionId: 's1', bookId: 'b1' }),
    chatOpen: false,
    bindSession: () => null,
    rememberSession: () => {},
    forgetSession: () => {},
    newConversation: false,
    startNewConversation: () => { started += 1 },
    clearNewConversation: () => {},
    setChatOpen: () => {},
    setChatTab: () => {},
    setDraft: () => {},
    setChatError: () => {},
  })
  const model = harness.render(hook)
  assert.equal(await model.createConversation(), true)
  assert.equal(started, 1)
  assert.deepEqual(calls, [])
})
test('memory_and_role_polls_follow_the_gate_and_idle_cap', async () => {
  const pollers: Array<[string, (options: {
    call: CallRpc
    t: TextFn
    activeBookId: string | null
    active: boolean
  }) => unknown]> = [['memory.status', useMemory], ['role.status', useRole]]
  for (const [endpoint, poll] of pollers) {
    const harness = createHarness()
    const calls: string[] = []
    let active = false
    const hook = () => poll({
      call: async (name: string) => { calls.push(name); return { mode: 'on' } },
      t: key => key,
      activeBookId: 'b1',
      active,
    })
    harness.render(hook)
    harness.flush()
    await settle()
    assert.equal(calls.length, 0)
    active = true
    harness.render(hook)
    harness.flush()
    await settle()
    assert.deepEqual(calls, [endpoint])
    assert.equal(harness.lastTimerMs(), 5000)
    harness.nextTimer()
    await settle()
    assert.equal(harness.lastTimerMs(), 10_000)
    harness.nextTimer()
    await settle()
    assert.equal(harness.lastTimerMs(), 20_000)
  }
})
test('action_receipts_stop_when_inactive_and_catch_up_on_resume', async () => {
  const harness = createHarness()
  const calls: string[] = []
  let receipts: any[] = []
  let active = false
  const hook = () => useActionReceipts({
    call: async (endpoint: string, payload: any) => {
      calls.push(`${endpoint}:${payload?.action ?? ''}`)
      return { receipts }
    },
    bookId: 'b1',
    active,
  })
  harness.render(hook)
  harness.flush()
  await settle()
  assert.equal(calls.length, 0)
  active = true
  harness.render(hook)
  harness.flush()
  await settle()
  assert.deepEqual(calls, ['readerReceipts:list'])
  assert.equal(harness.lastTimerMs(), 2000)
  harness.nextTimer()
  await settle()
  assert.equal(harness.lastTimerMs(), 4000)
  receipts = [{ id: 'r1' }]
  harness.nextTimer()
  await settle()
  assert.equal(harness.lastTimerMs(), 2000)
  const model = harness.render(hook)
  assert.deepEqual(model.receipts.map(receipt => receipt.id), ['r1'])
  active = false
  harness.render(hook)
  harness.flush()
  await model.undo('r1')
  assert.ok(calls.includes('readerReceipts:undo'))
})
test('reader_activation_reads_progress_without_reopening_book', async () => {
  const harness = createHarness()
  const calls: string[] = []
  const anchorTokens: number[] = []
  let activePanelId: string | null = null
  const hook = () => useReaderSync({
    runtime: { layout: { panelInfo: { subscribe: () => () => {}, getSnapshot: () => ({ activePanelId }) } } },
    call: async (endpoint: string) => {
      calls.push(endpoint)
      return endpoint === 'state' ? { progress: { b1: { chapterId: 'scan', chapterFraction: 0.4 } } } : {}
    },
    screen: { kind: 'book', detail: { book: { id: 'b1' }, toc: [{ id: 'scan', page: 1 }], pageCount: 10 }, content: { chapterId: 'scan', title: '一', blocks: [] } },
    selectChapter: async () => true,
    setReadingAnchor: (value: any) => { if (value) anchorTokens.push(value.token) },
    anchorTokenRef: { current: 0 },
    navigationTokenRef: { current: 0 },
    progressSkipRef: { current: false },
  } as any)
  harness.render(hook)
  harness.flush()
  await settle()
  assert.deepEqual([...calls], [])
  activePanelId = 'dsh-readpilot'
  harness.render(hook)
  harness.flush()
  await settle()
  assert.deepEqual([...calls], ['state'])
  activePanelId = 'other-panel'
  harness.render(hook)
  harness.flush()
  await settle()
  activePanelId = 'dsh-readpilot'
  harness.render(hook)
  harness.flush()
  await settle()
  assert.deepEqual([...calls], ['state', 'state'], '重复激活只读取 state 进度')
  assert.ok(!calls.includes('open'))
  assert.ok(anchorTokens.length >= 2)
})
