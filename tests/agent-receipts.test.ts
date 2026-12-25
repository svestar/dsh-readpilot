import test from 'node:test'
import assert from 'node:assert/strict'
import { clearFeedback, getFeedback } from '../src/client/modules/common/feedback.ts'
import {
  announceAgentReceipts,
  markReceiptsAnnounced,
} from '../src/client/modules/reader/agent-receipts.ts'
import { useActionReceipts } from '../src/client/modules/reader/use-action-receipts.ts'
import { ActionDrawer, groupReceiptsBySession } from '../src/client/modules/reader/ActionDrawer.ts'
import { READER_STYLES } from '../src/client/styles/reader.ts'
import { bindSearchRuntime, bindViewRuntime, collectNodes } from './support/search-runtime.ts'
import { createHarness } from './support/hook-harness.ts'
import type { ReaderActionReceipt } from '../src/shared/contracts/actions.ts'
import type { CallRpc, TextFn } from '../src/client/lib/types.ts'

const text = ((key: string) => key) as TextFn

function receipt(id: string, overrides: Partial<ReaderActionReceipt> = {}): ReaderActionReceipt {
  return {
    id,
    type: 'annotation.add',
    bookId: 'b1',
    summary: `summary-${id}`,
    createdAt: 1,
    undoable: true,
    ...overrides,
  }
}

function tick(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0))
}

/** 轮询 hook 依赖 window 定时器；Node 里补一个不触发 tick 的替身。 */
function installWindow(context: { after(run: () => void): void }): void {
  const host = globalThis as any
  const previous = host.window
  host.window = { setTimeout: () => 0, clearTimeout: () => {} }
  context.after(() => {
    if (previous === undefined) delete host.window
    else host.window = previous
  })
}

test('agent_receipts_notify_once_with_undo', async () => {
  clearFeedback()
  const undone: string[] = []
  const list = [receipt('once-2', { createdAt: 2 }), receipt('once-1')]
  announceAgentReceipts(text, list, id => { undone.push(id) })
  assert.deepEqual(
    getFeedback().map(item => item.message),
    ['agentActionNoticesummary-once-1', 'agentActionNoticesummary-once-2'],
  )
  announceAgentReceipts(text, list, id => { undone.push(id) })
  assert.equal(getFeedback().length, 2)
  await getFeedback()[0].action?.run()
  assert.deepEqual(undone, ['once-1'])
})

test('agent_receipts_skip_primed_undone_and_unundoable', () => {
  clearFeedback()
  markReceiptsAnnounced([receipt('primed')])
  announceAgentReceipts(text, [receipt('primed')], () => {})
  assert.equal(getFeedback().length, 0)
  announceAgentReceipts(text, [receipt('undone', { undoneAt: 5 })], () => {})
  assert.equal(getFeedback().length, 0)
  announceAgentReceipts(text, [receipt('plain', { undoable: false })], () => {})
  assert.equal(getFeedback().length, 1)
  assert.equal(getFeedback()[0].action, undefined)
})

test('action_receipts_announce_new_receipts_after_first_load', async context => {
  clearFeedback()
  installWindow(context)
  const list: ReaderActionReceipt[] = [receipt('backlog')]
  const calls: unknown[][] = []
  const call = (async (endpoint: string, payload: any) => {
    calls.push([endpoint, payload])
    return payload.action === 'list' ? { receipts: [...list] } : { undone: true }
  }) as CallRpc
  const runtime = bindSearchRuntime()
  const value = runtime.render(() => useActionReceipts({ call, bookId: 'b1', t: text }))
  await tick()
  assert.equal(getFeedback().length, 0)

  list.push(receipt('fresh'))
  await value.refresh()
  const [item] = getFeedback()
  assert.equal(item.message, 'agentActionNoticesummary-fresh')
  await item.action?.run()
  const undone = calls.find(([, payload]) => (payload as any)?.action === 'undo')
  assert.deepEqual(undone, ['readerReceipts', { action: 'undo', receiptId: 'fresh', bookId: 'b1' }])
})

/** BUG-379：已经显示的成功 toast 仍持有撤销动作，切书后也必须移除。 */
test('action_receipts_switch_book_dismisses_existing_undo_toast', async context => {
  clearFeedback()
  installWindow(context)
  const list: ReaderActionReceipt[] = [receipt('backlog', { bookId: 'A' })]
  const call = (async (_endpoint: string, payload: any) => {
    if (payload.action === 'list') return { receipts: payload.bookId === 'A' ? [...list] : [] }
    return { undone: true }
  }) as CallRpc
  const runtime = bindSearchRuntime()
  let bookId = 'A'
  let view = runtime.render(() => useActionReceipts({ call, bookId, active: true, t: text }))
  await tick()
  assert.equal(getFeedback().length, 0, '首次加载只登记，不提示')
  list.push(receipt('switch-toast', { bookId: 'A' }))
  await view.refresh()
  assert.equal(getFeedback().length, 1)

  bookId = 'B'
  view = runtime.render(() => useActionReceipts({ call, bookId, active: true, t: text }))
  assert.equal(getFeedback().length, 0, '切书后旧书 toast 的撤销动作不得继续显示')
})

/** BUG-379：卸载失效旧 hook，迟到的 list 不得重新提示，旧书回执不能在新书撤销。 */
test('action_receipts_unmounted_late_response_does_not_announce_for_new_book', async context => {
  clearFeedback()
  installWindow(context)
  const deferred = () => {
    let resolve!: (value: any) => void
    const promise = new Promise<any>(done => { resolve = done })
    return { promise, resolve }
  }
  const first = deferred()
  const late = deferred()
  let aLists = 0
  const calls: Array<[string, any]> = []
  const call = (async (endpoint: string, payload: any) => {
    calls.push([endpoint, payload])
    if (payload.action === 'list') {
      if (payload.bookId === 'A') return aLists++ === 0 ? first.promise : late.promise
      if (payload.bookId === 'B') return { receipts: [] }
    }
    return { undone: true }
  }) as CallRpc

  const a = createHarness()
  let aView = a.mount(() => useActionReceipts({ call, bookId: 'A', active: true, t: text }))
  assert.equal(aLists, 1)
  first.resolve({ receipts: [receipt('a-backlog', { bookId: 'A' })] })
  await tick()
  aView = a.mount(() => useActionReceipts({ call, bookId: 'A', active: true, t: text }))
  const inFlight = aView.refresh()
  assert.equal(aLists, 2)

  a.cleanup()
  late.resolve({ receipts: [receipt('a-late', { bookId: 'A' })] })
  await inFlight
  await tick()

  const b = createHarness()
  b.mount(() => useActionReceipts({ call, bookId: 'B', active: true, t: text }))
  await tick()
  const lingering = getFeedback()[0]
  if (lingering?.action) await lingering.action.run()
  assert.equal(getFeedback().length, 0, '卸载后迟到 list 不得重新显示旧书 toast')
  assert.equal(
    calls.some(([endpoint, payload]) => endpoint === 'readerReceipts' && payload.action === 'undo'),
    false,
    '旧书回执不能在打开新书后经残留 toast 撤销',
  )
  b.cleanup()
})

/** BUG-379：切书立即清空旧书回执，旧请求或刷新迟到也不能覆盖新书。 */
test('action_receipts_switch_book_drops_stale_state_and_responses', async context => {
  clearFeedback()
  installWindow(context)
  const deferred = () => {
    let resolve!: (value: any) => void
    const promise = new Promise<any>(done => { resolve = done })
    return { promise, resolve }
  }
  const aInitial = deferred()
  const aLateRefresh = deferred()
  const bInitial = deferred()
  let aLists = 0
  const listBooks: Array<string | undefined> = []
  const call = (async (_endpoint: string, payload: any) => {
    if (payload.action === 'list') {
      listBooks.push(payload.bookId)
      if (payload.bookId === 'A') return aLists++ === 0 ? aInitial.promise : aLateRefresh.promise
      if (payload.bookId === 'B') return bInitial.promise
    }
    return { undone: true }
  }) as CallRpc
  const runtime = bindSearchRuntime()
  let bookId: string | null = 'A'
  let view = runtime.render(() => useActionReceipts({ call, bookId, active: true }))
  aInitial.resolve({ receipts: [receipt('a-old', { bookId: 'A' })] })
  await tick()
  view = runtime.render(() => useActionReceipts({ call, bookId, active: true }))
  assert.deepEqual(view.receipts.map(item => item.id), ['a-old'])
  const oldRefresh = view.refresh()

  bookId = 'B'
  view = runtime.render(() => useActionReceipts({ call, bookId, active: true }))
  assert.deepEqual(view.receipts, [], '切到 B 的当次渲染就不能显示 A 的回执')
  bInitial.resolve({ receipts: [receipt('b-new', { bookId: 'B' })] })
  await tick()
  view = runtime.render(() => useActionReceipts({ call, bookId, active: true }))
  assert.deepEqual(view.receipts.map(item => item.id), ['b-new'])

  aLateRefresh.resolve({ receipts: [receipt('a-late', { bookId: 'A' })] })
  await oldRefresh
  await tick()
  view = runtime.render(() => useActionReceipts({ call, bookId, active: true }))
  assert.deepEqual(view.receipts.map(item => item.id), ['b-new'], 'A 的迟到刷新不能覆盖 B')
  assert.deepEqual(listBooks, ['A', 'A', 'B'])
})

test('action_receipts_report_undo_failure', async context => {
  clearFeedback()
  installWindow(context)
  const previousWarn = console.warn
  console.warn = () => {}
  context.after(() => { console.warn = previousWarn })
  const call = (async (_endpoint: string, payload: any) => {
    if (payload.action === 'list') return { receipts: [receipt('expired')] }
    throw Object.assign(new Error('动作回执不存在或已过期'), { code: 'receipt-not-found' })
  }) as CallRpc
  const runtime = bindSearchRuntime()
  const value = runtime.render(() => useActionReceipts({ call, bookId: 'b1', t: text }))
  await tick()
  await value.undo('expired')
  const [item] = getFeedback()
  assert.equal(item.tone, 'error')
  assert.equal(item.message, 'error.undo-failederrorSeparator动作回执不存在或已过期')
})

test('action_drawer_groups_receipts_by_session', () => {
  const groups = groupReceiptsBySession(text, [
    receipt('a2', { sessionId: 's1', createdAt: 3 }),
    receipt('b1', { sessionId: 's2', createdAt: 2 }),
    receipt('a1', { sessionId: 's1', createdAt: 1 }),
    receipt('u1', { createdAt: 0 }),
  ])
  assert.deepEqual(groups.map(group => group.key), ['s1', 's2', 'unknown'])
  assert.deepEqual(groups[0].receipts.map(item => item.id), ['a2', 'a1'])
  assert.equal(groups[2].label, 'actionHistorySessionUnknown')
})

test('action_drawer_lists_sessions_and_undoes_a_receipt', () => {
  bindViewRuntime()
  const undone: string[] = []
  const nodes = collectNodes(ActionDrawer({
    t: text,
    receipts: [
      receipt('a2', { sessionId: 's1', createdAt: 3 }),
      receipt('b1', { sessionId: 's2', createdAt: 2 }),
    ],
    busyId: null,
    sessions: [{
      sessionId: 's1',
      title: '第一章伴读',
      updatedAt: 0,
      boundBookId: null,
      boundBookTitle: null,
    }],
    onUndo: id => { undone.push(id) },
    onRefresh: () => {},
    onClose: () => {},
  }))
  const labels = nodes
    .filter(node => node.props?.className === 'dsh-readpilot-action-drawer-session')
    .map(node => node.children[0])
  assert.deepEqual(labels, ['第一章伴读', 's2'])
  const rows = nodes.filter(node => node.props?.className === 'dsh-readpilot-action-history-row')
  assert.equal(rows.length, 2)
  const buttons = nodes.filter(node => node.type === 'button' && node.children[0] === 'undo')
  assert.equal(buttons.length, 2)
  buttons[0].props.onClick()
  assert.deepEqual(undone, ['a2'])
})

test('action_drawer_overlays_without_reflowing', () => {
  const rule = READER_STYLES.match(/\.dsh-readpilot-action-drawer\{[^}]*\}/)?.[0] ?? ''
  assert.ok(rule.includes('position:absolute'))
  assert.ok(rule.includes('right:0'))
  assert.equal(rule.includes('grid-template-columns'), false)
})
