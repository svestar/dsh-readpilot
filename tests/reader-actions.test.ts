import test from 'node:test'
import assert from 'node:assert/strict'
import { createReaderApi } from '../src/host/app.ts'
import { createReaderActionStore } from '../src/host/modules/actions/store.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

test('reader_actions_take_marks_executing_and_filters_by_type_and_book', () => {
  const store = createReaderActionStore()
  const goto = store.push({ type: 'goto', bookId: 'a', chapterId: 'c1' })
  const notes = store.push({ type: 'notesRefresh', bookId: 'b' })
  const library = store.push({ type: 'libraryRefresh' })

  const taken = store.take({ types: ['goto'] })
  assert.equal(taken.length, 1)
  assert.equal(taken[0].id, goto.id)
  assert.equal(taken[0].state, 'executing')
  assert.equal(taken[0].attempts, 1)
  assert.deepEqual(store.take({ types: ['goto'] }), [])
  assert.deepEqual(store.take({ types: ['notesRefresh'], bookId: 'a' }), [])
  assert.equal(store.take({ types: ['notesRefresh'], bookId: 'b' })[0].id, notes.id)
  assert.equal(store.take({ types: ['libraryRefresh'] })[0].id, library.id)
  assert.deepEqual(store.take(), [])
})

test('reader_actions_take_select_actions', () => {
  const store = createReaderActionStore()
  const action = store.push({
    type: 'select',
    bookId: 'a',
    chapterId: 'c1',
    offset: 3,
    quote: '原文',
    blockIndex: 0,
    blockOffset: 3,
    dedupeKey: 'select:a:c1:3:原文',
  })
  const duplicate = store.push({
    type: 'select',
    bookId: 'a',
    chapterId: 'c1',
    offset: 3,
    quote: '原文',
    blockIndex: 0,
    blockOffset: 3,
    dedupeKey: 'select:a:c1:3:原文',
  })
  assert.equal(duplicate.id, action.id)
  const taken = store.take({ types: ['select'] })
  assert.equal(taken.length, 1)
  assert.equal(taken[0].quote, '原文')
  assert.equal(taken[0].blockIndex, 0)
  assert.equal(taken[0].blockOffset, 3)
  const done = store.ack({
    actionId: action.id,
    state: 'succeeded',
    attempt: taken[0].attempts,
  })
  assert.equal(done?.state, 'succeeded')
})

test('reader_actions_take_all_returns_every_type', () => {
  const store = createReaderActionStore()
  store.push({ type: 'open_panel', bookId: 'a', chapterId: 'c1' })
  store.push({ type: 'libraryRefresh' })
  assert.deepEqual(store.take().map(action => action.type), ['open_panel', 'libraryRefresh'])
})

test('reader_actions_dedupe_only_while_active', () => {
  const store = createReaderActionStore()
  const first = store.push({ type: 'goto', bookId: 'a', chapterId: 'c1', dedupeKey: 'same' })
  const duplicate = store.push({ type: 'goto', bookId: 'a', chapterId: 'c1', dedupeKey: 'same' })
  assert.equal(duplicate.id, first.id)
  store.take()
  const executing = store.push({ type: 'goto', bookId: 'a', chapterId: 'c1', dedupeKey: 'same' })
  assert.equal(executing.id, first.id)
  store.ack({ actionId: first.id, state: 'succeeded', attempt: store.getAction(first.id)!.attempts })
  const next = store.push({ type: 'goto', bookId: 'a', chapterId: 'c1', dedupeKey: 'same' })
  assert.notEqual(next.id, first.id)
})

test('reader_actions_retry_after_failure_until_attempts_are_exhausted', () => {
  const store = createReaderActionStore()
  const action = store.push({ type: 'goto', bookId: 'a', chapterId: 'c1' })
  const first = store.take()
  const requeued = store.ack({
    actionId: action.id,
    state: 'failed',
    attempt: first[0].attempts,
    error: 'reader busy',
    retryable: true,
  })
  assert.equal(requeued?.state, 'queued')
  assert.equal(requeued?.error?.retryable, true)
  const second = store.take()
  assert.equal(second[0].attempts, 2)
  store.ack({
    actionId: action.id,
    state: 'failed',
    attempt: second[0].attempts,
    error: 'reader busy',
    retryable: true,
  })
  const third = store.take()
  assert.equal(third[0].attempts, 3)
  const failed = store.ack({
    actionId: action.id,
    state: 'failed',
    attempt: third[0].attempts,
    error: 'reader busy',
    retryable: true,
  })
  assert.equal(failed?.state, 'failed')
  assert.equal(store.take().length, 0)
  const retried = store.retryAction(action.id)
  assert.equal(retried?.state, 'queued')
  assert.equal(retried?.attempts, 0)
  assert.equal(retried?.error, undefined)
})

test('reader_actions_recover_an_expired_lease', () => {
  let now = 1_000
  const store = createReaderActionStore(() => now)
  const action = store.push({ type: 'goto', bookId: 'a', chapterId: 'c1' })
  assert.equal(store.take()[0].attempts, 1)
  now += 15_001
  const recovered = store.take()
  assert.equal(recovered[0].id, action.id)
  assert.equal(recovered[0].attempts, 2)
  assert.equal(recovered[0].state, 'executing')
})

test('reader_actions_become_retryable_failures_after_the_last_lease', () => {
  let now = 1_000
  const store = createReaderActionStore(() => now)
  const action = store.push({ type: 'goto', bookId: 'a', chapterId: 'c1' })
  store.take()
  now += 15_001
  store.take()
  now += 15_001
  store.take()
  now += 15_001
  assert.equal(store.take().length, 0)
  const failed = store.getAction(action.id)
  assert.equal(failed?.state, 'failed')
  assert.equal(failed?.error?.retryable, true)
})

test('reader_actions_require_take_before_ack', () => {
  const store = createReaderActionStore()
  const action = store.push({ type: 'goto', bookId: 'a', chapterId: 'c1' })
  const early = store.ack({ actionId: action.id, state: 'succeeded', attempt: 0 })
  assert.equal(early?.state, 'queued')
  assert.equal(store.getAction(action.id)?.state, 'queued')
})

test('reader_actions_ignore_a_late_ack_after_a_lease_expiry', () => {
  let now = 1_000
  const store = createReaderActionStore(() => now)
  const action = store.push({ type: 'goto', bookId: 'a', chapterId: 'c1' })
  store.take()
  now += 15_001
  const queued = store.getAction(action.id)
  assert.equal(queued?.state, 'queued')
  assert.equal(queued?.attempts, 1)
  const late = store.ack({ actionId: action.id, state: 'succeeded', attempt: 1 })
  assert.equal(late?.state, 'queued')
  const retaken = store.take()
  assert.equal(retaken[0].attempts, 2)
  assert.equal(store.ack({ actionId: action.id, state: 'succeeded' })?.state, 'executing')
  assert.equal(store.ack({ actionId: action.id, state: 'succeeded', attempt: 2 })?.state, 'succeeded')
})

test('reader_actions_ignore_a_stale_ack_after_a_new_lease', () => {
  let now = 1_000
  const store = createReaderActionStore(() => now)
  const action = store.push({ type: 'goto', bookId: 'a', chapterId: 'c1' })
  store.take()
  now += 15_001
  store.take()
  const stale = store.ack({ actionId: action.id, state: 'succeeded', attempt: 1 })
  assert.equal(stale?.state, 'executing')
  assert.equal(stale?.attempts, 2)
  assert.equal(store.ack({ actionId: action.id, state: 'succeeded', attempt: 2 })?.state, 'succeeded')
})

test('reader_actions_cancel_and_idempotent_ack', () => {
  const store = createReaderActionStore()
  const action = store.push({ type: 'goto', bookId: 'a', chapterId: 'c1' })
  store.take()
  assert.equal(store.cancelAction(action.id)?.state, 'cancelled')
  const late = store.ack({ actionId: action.id, state: 'succeeded' })
  assert.equal(late?.state, 'cancelled')
  assert.equal(store.retryAction(action.id)?.state, 'cancelled')
})

test('reader_receipts_can_be_listed_and_marked_undone', () => {
  const store = createReaderActionStore()
  const receipt = store.addReceipt({
    type: 'annotation.add',
    bookId: 'a',
    bookTitle: '书',
    summary: '新增批注',
    undo: { kind: 'deleteNote', bookId: 'a', noteId: 'n1' },
  })
  assert.equal(receipt.undoable, true)
  const listed = store.listReceipts({ bookId: 'a' })
  assert.equal(listed.length, 1)
  assert.equal(listed[0].id, receipt.id)
  assert.equal(store.listReceipts({ bookId: 'b' }).length, 0)
  assert.equal(store.getReceipt(receipt.id)?.summary, '新增批注')
  assert.ok(store.markUndone(receipt.id)?.undoneAt)
  assert.equal(store.getReceipt(receipt.id)?.undoneAt !== undefined, true)
})

test('reader_note_list_includes_recent_actions', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id

  await api.toolNote({ action: 'add', book: bookId, chapter: 'c001', quote: '测试引用', note: '列表动作' })
  const listed = await api.toolNote({ action: 'list', book: bookId })
  assert.ok(Array.isArray(listed.recentActions))
  assert.ok(listed.recentActions.some((action: any) => action.type === 'annotation.add' && action.status === 'applied'))

  const receipts = await api.readerReceipts({ action: 'list', bookId })
  const receipt = receipts.receipts.find((item: any) => item.type === 'annotation.add')
  assert.ok(receipt)
  await api.readerReceipts({ action: 'undo', receiptId: receipt.id, bookId })
  const undone = await api.toolNote({ action: 'list', book: bookId })
  const summary = undone.recentActions.find((action: any) => action.type === 'annotation.add')
  assert.equal(summary?.status, 'undone_by_user')
  assert.ok(summary?.undoneAt)
})

/** BUG-379：撤销必须带当前书，Host 拒绝缺书或错书的回执。 */
test('reader_receipts_undo_matches_current_book', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  await api.toolNote({ action: 'add', book: bookId, chapter: 'c001', quote: '测试引用', note: '保留的批注' })
  const receipts = await api.readerReceipts({ action: 'list', bookId })
  const receipt = receipts.receipts.find((item: any) => item.type === 'annotation.add')
  const noteCount = async () => (await api.handleRpc('notes', { action: 'list', bookId })).value.notes.length
  assert.equal(await noteCount(), 1)

  await assert.rejects(
    () => api.readerReceipts({ action: 'undo', receiptId: receipt.id }),
    (error: any) => error?.code === 'invalid-reader-action',
  )
  await assert.rejects(
    () => api.readerReceipts({ action: 'undo', receiptId: receipt.id, bookId: 'another-book' }),
    (error: any) => error?.code === 'invalid-reader-action',
  )
  assert.equal(await noteCount(), 1, '错误书或缺失当前书不得改动原书数据')
  const done = await api.readerReceipts({ action: 'undo', receiptId: receipt.id, bookId })
  assert.equal(done.undone, true)
  assert.equal(await noteCount(), 0)
})
