import test from 'node:test'
import assert from 'node:assert/strict'
import { createReaderActionStore } from '../src/host/modules/actions/store.ts'
import { useReaderActions } from '../src/client/modules/reader/use-reader-actions.ts'
import { createHarness, settle } from './support/hook-harness.ts'
import type { ReaderAction, ReaderActionType } from '../src/shared/contracts/actions.ts'

function captureIntervals() {
  const callbacks: Array<() => void> = []
  const host = globalThis as any
  const originalSet = host.setInterval
  const originalClear = host.clearInterval
  host.setInterval = (fn: () => void) => { callbacks.push(fn); return callbacks.length }
  host.clearInterval = () => {}
  return {
    poll() { for (const callback of [...callbacks]) callback() },
    restore() { host.setInterval = originalSet; host.clearInterval = originalClear },
  }
}

function storeCall(store: ReturnType<typeof createReaderActionStore>) {
  return (async (endpoint: string, payload: any) => {
    if (endpoint !== 'readerActions') return {}
    if (payload.action === 'take') {
      return { actions: store.take({ types: payload.types, bookId: payload.bookId }) }
    }
    if (payload.action === 'ack') {
      return {
        action: store.ack({
          actionId: payload.actionId,
          state: payload.state,
          attempt: payload.attempt,
          ...(payload.error === undefined ? {} : { error: payload.error }),
          ...(payload.retryable === undefined ? {} : { retryable: payload.retryable }),
        }),
      }
    }
    return {}
  }) as any
}

/** BUG-387：主、侧栏两个真实 poller 同时挂载时，侧栏不得先取走同书导航动作。 */
test('old_poll_failure_does_not_release_busy_of_new_reader', async t => {
  const intervals = captureIntervals()
  const harness = createHarness()
  const host = globalThis as any
  const previousWindow = host.window
  host.window = { setTimeout: () => 0, clearTimeout: () => {} }
  t.after(() => {
    harness.cleanup()
    intervals.restore()
    if (previousWindow === undefined) delete host.window
    else host.window = previousWindow
  })
  const store = createReaderActionStore()
  const call = storeCall(store)
  let rejectOld!: (error: Error) => void
  let bookId = 'book-a', takes = 0
  const wrapper = (async (endpoint: string, payload: any) => {
    if (endpoint === 'readerActions' && payload.action === 'take' && ++takes === 1) {
      return new Promise((_resolve, reject) => { rejectOld = reject })
    }
    return call(endpoint, payload)
  }) as any
  let activeActions = 0, maxActiveActions = 0
  let resumeAction: (() => void) | undefined
  const actionGate = new Promise<void>(resolve => { resumeAction = resolve })
  const hook = () => useReaderActions({
    call: wrapper, bookId, intervalMs: 1000, types: ['goto'], onAction: async () => {
      activeActions++; maxActiveActions = Math.max(maxActiveActions, activeActions)
      await actionGate
      activeActions--
    },
  })
  harness.mount(hook)
  await settle()
  bookId = 'book-b'
  harness.mount(hook)
  await settle()
  const next = store.push({ type: 'goto', bookId, chapterId: 'c3' })
  intervals.poll()
  rejectOld(new Error('offline'))
  await settle()
  intervals.poll()
  await settle()
  assert.equal(maxActiveActions, 1, '旧失败不得让新作用域在动作未结束时再次执行')
  resumeAction?.()
  await settle()
  assert.equal(store.getAction(next.id)?.state, 'succeeded')
})

test('reader_actions_mounted_main_reader_owns_navigation_over_sidebar_poller', async t => {
  const intervals = captureIntervals()
  t.after(() => intervals.restore())
  const store = createReaderActionStore()
  const call = storeCall(store)
  const mainGot: ReaderAction[] = []
  const sidebarGot: ReaderAction[] = []
  const mainHarness = createHarness()
  const sidebarHarness = createHarness()
  t.after(() => { mainHarness.cleanup(); sidebarHarness.cleanup() })
  const sidebarTypes: ReaderActionType[] = ['goto', 'open_panel', 'notesRefresh']

  mainHarness.mount(() => useReaderActions({
    call, bookId: 'book-a', intervalMs: 1000, onAction: action => { mainGot.push(action) },
  }))
  await settle()
  const goto = store.push({ type: 'goto', bookId: 'book-a', chapterId: 'c2' })

  sidebarHarness.mount(() => useReaderActions({
    call, bookId: 'book-a', types: sidebarTypes, intervalMs: 1000, role: 'sidebar',
    onAction: action => { sidebarGot.push(action) },
  }))
  await settle()
  assert.equal(sidebarGot.length, 0, '主阅读器挂载时侧栏不得取走导航动作')
  assert.equal(store.getAction(goto.id)?.state, 'queued', '动作留给主阅读器')

  intervals.poll()
  await settle()
  assert.deepEqual(mainGot.map(action => action.id), [goto.id], '主阅读器最终收到并执行导航动作')
  assert.equal(store.getAction(goto.id)?.state, 'succeeded', '主阅读器执行后 ack 成功')
  assert.equal(sidebarGot.length, 0)

  // 主阅读器卸载后，侧栏仍要接管导航动作，包括打开其他书的资源。
  mainHarness.cleanup()
  const next = store.push({ type: 'goto', bookId: 'book-a', chapterId: 'c3' })
  intervals.poll()
  await settle()
  assert.deepEqual(sidebarGot.map(action => action.id), [next.id], '无主阅读器时侧栏继续消费当前书导航')
  assert.equal(store.getAction(next.id)?.state, 'succeeded')

  const otherBook = store.push({ type: 'open_panel', bookId: 'book-b', chapterId: 'c4' })
  intervals.poll()
  await settle()
  assert.deepEqual(sidebarGot.map(action => action.id), [next.id, otherBook.id], '无主阅读器时侧栏仍可接管跨书导航')
  assert.equal(store.getAction(otherBook.id)?.state, 'succeeded')
})
