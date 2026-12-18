import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FeedbackHost,
  clearFeedback,
  dismissFeedback,
  getFeedback,
  notify,
  subscribeFeedback,
} from '../src/client/modules/common/feedback.ts'
import { bindViewRuntime, collectNodes } from './support/search-runtime.ts'
import {
  notifyAdded,
  notifyDeleted,
  notifyFailed,
  notifySaved,
} from '../src/client/modules/notes/note-feedback.ts'

test('notify_queues_and_publishes_once', () => {
  clearFeedback()
  let calls = 0
  const off = subscribeFeedback(() => { calls += 1 })
  const id = notify({ tone: 'success', message: 'saved' })
  off()
  assert.equal(calls, 1)
  assert.equal(getFeedback().length, 1)
  assert.equal(getFeedback()[0].id, id)
  assert.equal(getFeedback()[0].tone, 'success')
})

test('notify_keeps_action', () => {
  clearFeedback()
  let undone = 0
  notify({ tone: 'success', message: 'added', action: { label: 'undo', run: () => { undone += 1 } } })
  const [item] = getFeedback()
  assert.equal(item.action?.label, 'undo')
  item.action?.run()
  assert.equal(undone, 1)
})

test('error_items_stay_until_dismissed', () => {
  clearFeedback()
  const id = notify({ tone: 'error', message: 'failed' })
  assert.equal(getFeedback().length, 1)
  dismissFeedback(id)
  assert.equal(getFeedback().length, 0)
})

test('dismiss_ignores_unknown_ids', () => {
  clearFeedback()
  let calls = 0
  const off = subscribeFeedback(() => { calls += 1 })
  dismissFeedback(4242)
  assert.equal(calls, 0)
  const id = notify({ tone: 'error', message: 'failed' })
  dismissFeedback(id)
  dismissFeedback(id)
  off()
  assert.equal(calls, 2)
  assert.equal(getFeedback().length, 0)
})

test('notify_caps_the_queue', () => {
  clearFeedback()
  for (let index = 0; index < 6; index += 1) notify({ tone: 'error', message: `m${index}` })
  const items = getFeedback()
  assert.equal(items.length, 4)
  assert.deepEqual(items.map(item => item.message), ['m2', 'm3', 'm4', 'm5'])
})

test('subscribe_returns_working_unsubscribe', () => {
  clearFeedback()
  let calls = 0
  const off = subscribeFeedback(() => { calls += 1 })
  off()
  notify({ tone: 'error', message: 'ignored' })
  assert.equal(calls, 0)
})

test('clear_feedback_empties_the_queue', () => {
  notify({ tone: 'error', message: 'a' })
  notify({ tone: 'error', message: 'b' })
  clearFeedback()
  assert.equal(getFeedback().length, 0)
})

const t = ((key: string) => key) as (key: string) => string

test('notify_added_offers_delete_undo', async () => {
  clearFeedback()
  const calls: unknown[][] = []
  let reloaded = 0
  notifyAdded(t, 'added', 'note-1', {
    call: (async (...args: unknown[]) => { calls.push(args); return {} }) as never,
    bookId: 'book-1',
    reload: () => { reloaded += 1 },
  })
  const [item] = getFeedback()
  assert.equal(item.message, 'added')
  await item.action?.run()
  assert.deepEqual(calls, [['notes.delete', { bookId: 'book-1', noteId: 'note-1' }]])
  assert.equal(reloaded, 1)
})

test('notify_added_omits_undo_without_id', () => {
  clearFeedback()
  notifyAdded(t, 'added', undefined, {
    call: (async () => ({})) as never,
    bookId: 'book-1',
    reload: () => {},
  })
  assert.equal(getFeedback()[0].action, undefined)
})

test('notify_deleted_undo_re_adds_note', async () => {
  clearFeedback()
  const calls: unknown[][] = []
  notifyDeleted(t, {
    id: 'note-2',
    kind: 'annotation',
    color: 'green',
    chapterId: 'ch-1',
    blockIndex: 3,
    offset: 12,
    quote: 'text',
    note: 'thought',
    annotation: '',
  } as never, {
    call: (async (...args: unknown[]) => { calls.push(args); return {} }) as never,
    bookId: 'book-1',
    reload: () => {},
  })
  const [item] = getFeedback()
  assert.equal(item.message, 'noteDeleted')
  await item.action?.run()
  assert.equal(calls.length, 1)
  const [endpoint, payload] = calls[0] as [string, Record<string, unknown>]
  assert.equal(endpoint, 'notes.add')
  assert.equal(payload.kind, 'annotation')
  assert.equal(payload.color, 'green')
  assert.equal(payload.blockIndex, 3)
  assert.equal(payload.offset, 12)
  assert.equal(payload.quote, 'text')
  assert.equal(payload.note, 'thought')
})

test('notify_deleted_omits_undo_without_position', () => {
  clearFeedback()
  notifyDeleted(t, { id: 'note-3', kind: 'bookmark' } as never, {
    call: (async () => ({})) as never,
    bookId: 'book-1',
    reload: () => {},
  })
  assert.equal(getFeedback()[0].message, 'bookmarkRemoved')
  assert.equal(getFeedback()[0].action, undefined)
})

test('notify_saved_and_failed_report_tone', () => {
  clearFeedback()
  notifySaved(t)
  assert.equal(getFeedback()[0].tone, 'success')
  assert.equal(getFeedback()[0].message, 'noteSaved')
  clearFeedback()
  notifyFailed(t, 'noteSaveFailed', 'boom')
  assert.equal(getFeedback()[0].tone, 'error')
  assert.equal(getFeedback()[0].message, 'noteSaveFailederrorSeparatorboom')
})

test('notify_added_undo_failure_shows_error_feedback', async () => {
  clearFeedback()
  notifyAdded(t, 'added', 'note-1', {
    call: (async () => { throw new Error('离线') }) as never,
    bookId: 'book-1',
    reload: () => {},
  })
  const [item] = getFeedback()
  await item.action?.run()
  const error = getFeedback().find(entry => entry.tone === 'error')
  assert.equal(error?.message, 'error.undo-failederrorSeparator离线')
})

test('notify_deleted_undo_failure_shows_error_feedback', async () => {
  clearFeedback()
  notifyDeleted(t, {
    id: 'note-2',
    kind: 'annotation',
    color: 'green',
    chapterId: 'ch-1',
    blockIndex: 0,
    offset: 0,
    quote: 'text',
    note: '',
    annotation: '',
  } as never, {
    call: (async () => { throw new Error('宿主拒绝') }) as never,
    bookId: 'book-1',
    reload: () => {},
  })
  const [item] = getFeedback()
  await item.action?.run()
  const error = getFeedback().find(entry => entry.tone === 'error')
  assert.equal(error?.message, 'error.undo-failederrorSeparator宿主拒绝')
})

test('feedback_host_catches_action_rejection', async () => {
  clearFeedback()
  bindViewRuntime()
  const host = globalThis as any
  const previousDocument = host.document
  host.document = { body: {} }
  try {
    notify({
      tone: 'success',
      message: 'added',
      action: { label: 'undo', run: async () => { throw new Error('boom') } },
    })
    const tree = FeedbackHost({ t })
    const button = collectNodes(tree).find(node => node.props?.className === 'dsh-readpilot-feedback-action')
    assert.ok(button)
    button.props.onClick()
    assert.equal(getFeedback().length, 0)
    await new Promise(resolve => setTimeout(resolve, 0))
    assert.equal(getFeedback().length, 1)
    assert.equal(getFeedback()[0].tone, 'error')
    assert.equal(getFeedback()[0].message, 'error.undo-failederrorSeparatorboom')
  } finally {
    if (previousDocument === undefined) delete host.document
    else host.document = previousDocument
  }
})
