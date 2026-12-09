import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { documentVisible, useBackgroundGate } from '../src/client/modules/companion/background-gate.ts'
import { useCompanionSessions } from '../src/client/modules/companion/use-companion-sessions.ts'
import type { Screen } from '../src/client/lib/types.ts'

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
    if (name === '@deepseek-ai/dsh-client-ui-primitives') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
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
    nextFrame() {
      const frame = frames.shift()
      assert.ok(frame, '没有待触发的帧')
      frame()
    },
  }
}

/** 让 hook 里的 await 走完。 */
const settle = () => new Promise(resolve => setImmediate(resolve))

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
    chatOpen: true,
    bindSession: () => null,
    applyNewSessionPolicy: async () => {},
    rememberSession: () => {},
    forgetSession: () => {},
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
