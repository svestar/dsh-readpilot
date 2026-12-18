import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNoteFileStore, NoteFileError } from '../src/host/modules/notes/files/index.ts'
import { useLongNoteActions } from '../src/client/modules/notes/use-long-note-actions.ts'
import { bindSearchRuntime } from './support/search-runtime.ts'

async function makeRoot(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-note-history-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

const book = { id: 'abcdef1234567890', title: '三体', path: 'E:/Books/三体.epub' }

function pause(ms = 10): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

test('note_history_list_read_restore', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)

  const created = await store.create(book, { title: '人物', body: '第一版' })
  await pause()
  await store.write(book, created.note.id, { body: '第二版' })
  await pause()
  const latest = await store.write(book, created.note.id, { body: '第三版' })
  assert.match(latest.body, /第三版/)

  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 2)
  for (let index = 1; index < history.length; index += 1) {
    assert.ok(history[index - 1].createdAt >= history[index].createdAt)
  }

  const [newest, oldest] = history
  const newestEntry = await store.readHistory(book, created.note.id, newest.id)
  assert.match(newestEntry.body, /第二版/)
  await assert.rejects(
    () => store.readHistory(book, created.note.id, 'missing'),
    (error: any) => error?.code === 'invalid-history',
  )

  const oldestEntry = await store.readHistory(book, created.note.id, oldest.id)
  assert.equal(oldestEntry.id, oldest.id)
  assert.equal(oldestEntry.createdAt, oldest.createdAt)
  assert.match(oldestEntry.body, /第一版/)
  assert.match(oldestEntry.content, /^---\n/)
  assert.match(oldestEntry.content, /kind: topic/)
  assert.equal(oldestEntry.characters, oldestEntry.body.length)
  assert.equal(oldest.characters, oldestEntry.characters)

  await pause()
  const restored = await store.restoreHistory(book, created.note.id, oldest.id)
  assert.equal(restored.note.id, created.note.id)
  assert.match(restored.body, /第一版/)
  assert.equal(restored.hash, restored.note.hash)

  const current = await store.read(book, created.note.id)
  assert.match(current.body, /第一版/)
  assert.equal(current.hash, restored.hash)
  assert.equal(current.hash, created.hash)

  const after = await store.listHistory(book, created.note.id)
  assert.equal(after.length, 3)
  const added = after.find(entry => !history.some(old => old.id === entry.id))
  assert.ok(added)
  const snapshot = await store.readHistory(book, created.note.id, added.id)
  assert.match(snapshot.body, /第三版/)
})

test('note_history_rejects_invalid_id_and_missing_note', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)

  const created = await store.create(book, { title: '安全', body: '原始' })
  await store.write(book, created.note.id, { body: '更新' })
  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 1)

  const invalidIds = ['../book.md', '..\\book.md', '1234567890123-abcdef.md/..', '', 'book.md', '.history']
  for (const id of invalidIds) {
    await assert.rejects(
      () => store.readHistory(book, created.note.id, id),
      (error: any) => error?.code === 'invalid-history',
    )
    await assert.rejects(
      () => store.restoreHistory(book, created.note.id, id),
      (error: any) => error?.code === 'invalid-history',
    )
  }

  await assert.rejects(
    () => store.listHistory(book, '../bad'),
    (error: any) => error?.code === 'invalid-note',
  )

  await assert.rejects(
    () => store.listHistory(book, 'missing-note-id'),
    (error: any) => error?.code === 'note-not-found',
  )
  await assert.rejects(
    () => store.readHistory(book, 'missing-note-id', history[0].id),
    (error: any) => error?.code === 'note-not-found',
  )
  await assert.rejects(
    () => store.restoreHistory(book, 'missing-note-id', history[0].id),
    (error: any) => error?.code === 'note-not-found',
  )

  await assert.rejects(
    () => store.readHistory(book, created.note.id, '1234567890123-abcdef.md'),
    (error: any) => error?.code === 'history-not-found',
  )
  await assert.rejects(
    () => store.restoreHistory(book, created.note.id, '1234567890123-abcdef.md'),
    (error: any) => error?.code === 'history-not-found',
  )

  const current = await store.read(book, created.note.id)
  assert.match(current.body, /更新/)
  const remaining = await store.listHistory(book, created.note.id)
  assert.equal(remaining.length, 1)
  assert.equal(remaining[0].id, history[0].id)
})

test('note_history_respects_max_history', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root, { maxHistory: 3 })

  const created = await store.create(book, { title: '上限', body: '版本 1' })
  for (let version = 2; version <= 5; version += 1) {
    await pause()
    await store.write(book, created.note.id, { body: `版本 ${version}` })
  }

  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 3)
  const newest = await store.readHistory(book, created.note.id, history[0].id)
  assert.match(newest.body, /版本 4/)
})

test('history_request_is_ignored_after_switching_notes', async () => {
  const runtime = bindSearchRuntime()
  const calls: Array<{ endpoint: string; payload: any }> = []
  let releaseFirst: (value: any) => void = () => {}
  const call = (async (endpoint: string, payload: any) => {
    calls.push({ endpoint, payload })
    if (payload.id === 'note-a') {
      return await new Promise(resolve => { releaseFirst = resolve })
    }
    return { history: [{ id: 'b-history', createdAt: 2, characters: 5 }] }
  }) as any
  const base = {
    call,
    t: (key: string) => key,
    activeBookId: 'book-1',
    bookRef: { current: 'book-1' as string | null },
    setActive: () => {},
    setError: () => {},
    load: async () => {},
  }
  const activeA = { note: { id: 'note-a' }, body: '', hash: '' } as any
  const activeB = { note: { id: 'note-b' }, body: '', hash: '' } as any

  const stateA = runtime.render(() => useLongNoteActions({ ...base, active: activeA }))
  stateA.toggleHistory()
  const stateB1 = runtime.render(() => useLongNoteActions({ ...base, active: activeB }))
  stateB1.toggleHistory()
  const stateB2 = runtime.render(() => useLongNoteActions({ ...base, active: activeB }))
  stateB2.toggleHistory()
  await new Promise(resolve => setTimeout(resolve, 0))
  const stateB3 = runtime.render(() => useLongNoteActions({ ...base, active: activeB }))
  assert.deepEqual(stateB3.history.map(entry => entry.id), ['b-history'])

  releaseFirst({ history: [{ id: 'a-history', createdAt: 1, characters: 3 }] })
  await new Promise(resolve => setTimeout(resolve, 0))
  const stateB4 = runtime.render(() => useLongNoteActions({ ...base, active: activeB }))
  assert.deepEqual(stateB4.history.map(entry => entry.id), ['b-history'])
  assert.equal(calls.filter(item => item.endpoint === 'noteFiles.history').map(item => item.payload.id).join(','), 'note-a,note-b')
})

test('note_history_same_millisecond_keeps_write_order', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const realNow = Date.now
  const fixed = realNow()
  Date.now = () => fixed
  t.after(() => { Date.now = realNow })

  const created = await store.create(book, { title: '同毫秒', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  await store.write(book, created.note.id, { body: '版本 3' })
  await store.write(book, created.note.id, { body: '版本 4' })

  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 3)
  for (const entry of history) {
    assert.match(entry.id, /^\d{10,16}-[0-9a-f]{6,32}\.md$/)
  }
  for (let index = 1; index < history.length; index += 1) {
    assert.ok(history[index - 1].createdAt > history[index].createdAt)
  }
  const bodies: string[] = []
  for (const entry of history) {
    bodies.push((await store.readHistory(book, created.note.id, entry.id)).body)
  }
  assert.match(bodies[0], /版本 3/)
  assert.match(bodies[1], /版本 2/)
  assert.match(bodies[2], /版本 1/)

  const restored = await store.restoreHistory(book, created.note.id, history[0].id)
  assert.match(restored.body, /版本 3/)
})

test('note_history_concurrent_restore_is_serialized', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)

  const created = await store.create(book, { title: '并发恢复', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  await store.write(book, created.note.id, { body: '版本 3' })
  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 2)
  const [newest, oldest] = history
  assert.match((await store.readHistory(book, created.note.id, oldest.id)).body, /版本 1/)
  assert.match((await store.readHistory(book, created.note.id, newest.id)).body, /版本 2/)

  const [restoredOld, restoredNew] = await Promise.all([
    store.restoreHistory(book, created.note.id, oldest.id),
    store.restoreHistory(book, created.note.id, newest.id),
  ])
  assert.match(restoredOld.body, /版本 1/)
  assert.match(restoredNew.body, /版本 2/)
  assert.match((await store.read(book, created.note.id)).body, /版本 2/)

  const after = await store.listHistory(book, created.note.id)
  assert.equal(after.length, 4)
  const bodies: string[] = []
  for (const entry of after) {
    bodies.push((await store.readHistory(book, created.note.id, entry.id)).body)
  }
  assert.match(bodies[0], /版本 1/)
  assert.match(bodies[1], /版本 3/)
  assert.match(bodies[2], /版本 2/)
  assert.match(bodies[3], /版本 1/)

  const second = await store.create(book, { title: '并发写入', body: '版本 A' })
  await store.write(book, second.note.id, { body: '版本 B' })
  const secondHistory = await store.listHistory(book, second.note.id)
  assert.equal(secondHistory.length, 1)
  const [written, restored] = await Promise.all([
    store.write(book, second.note.id, { body: '版本 C' }),
    store.restoreHistory(book, second.note.id, secondHistory[0].id),
  ])
  assert.match(written.body, /版本 C/)
  assert.match(restored.body, /版本 A/)
  assert.match((await store.read(book, second.note.id)).body, /版本 A/)
  const merged = await store.listHistory(book, second.note.id)
  assert.equal(merged.length, 3)
  const mergedBodies: string[] = []
  for (const entry of merged) {
    mergedBodies.push((await store.readHistory(book, second.note.id, entry.id)).body)
  }
  assert.match(mergedBodies[0], /版本 C/)
  assert.match(mergedBodies[1], /版本 B/)
  assert.match(mergedBodies[2], /版本 A/)
})

test('note_history_book_note_isolated_after_recreate', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const old = await store.create(book, { kind: 'book', title: '整书笔记', body: '旧第一版' })
  await store.write(book, old.note.id, { body: '旧第二版' })
  const history = await store.listHistory(book, 'book')
  assert.equal(history.length, 1)
  const oldId = history[0].id
  assert.equal(await store.remove(book, 'book'), true)
  const recreated = await store.create(book, { kind: 'book', title: '整书笔记', body: '新总览' })
  assert.equal(recreated.note.id, 'book')
  assert.deepEqual(await store.listHistory(book, 'book'), [])
  await assert.rejects(
    () => store.readHistory(book, 'book', oldId),
    (error: any) => error?.code === 'history-not-found',
  )
  await assert.rejects(
    () => store.restoreHistory(book, 'book', oldId),
    (error: any) => error?.code === 'history-not-found',
  )
  assert.equal(await store.removeHistory(book, 'book', oldId), false)
  assert.match((await store.read(book, 'book')).body, /新总览/)
  await store.write(book, 'book', { body: '新第二版' })
  const fresh = await store.listHistory(book, 'book')
  assert.equal(fresh.length, 1)
  const snapshot = await store.readHistory(book, 'book', fresh[0].id)
  assert.match(snapshot.body, /新总览/)
  assert.doesNotMatch(snapshot.body, /旧第一版|旧第二版/)
})

test('note_history_bound_read_errors_propagate', async t => {
  const root = await makeRoot(t)
  let failDoc = false
  const readText = async (path: string) => {
    if (failDoc && path.endsWith('.doc')) throw Object.assign(new Error('denied'), { code: 'EACCES' })
    return readFile(path, 'utf8')
  }
  const store = createNoteFileStore(root, { readText })
  const created = await store.create(book, { title: '权限', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 1)
  failDoc = true
  const operations = [
    () => store.listHistory(book, created.note.id),
    () => store.readHistory(book, created.note.id, history[0].id),
    () => store.restoreHistory(book, created.note.id, history[0].id),
    () => store.removeHistory(book, created.note.id, history[0].id),
    () => store.clearHistory(book, created.note.id),
    () => store.write(book, created.note.id, { body: '版本 3' }),
  ]
  for (const operation of operations) {
    await assert.rejects(operation, (error: any) => error instanceof NoteFileError && error.code === 'invalid-note')
  }
  const bookDir = (await readdir(root)).find(name => name.startsWith('三体-abcdef12'))!
  const historyDir = join(root, bookDir, '.history', created.note.id)
  assert.ok((await readdir(historyDir)).includes(history[0].id))
  assert.match((await store.read(book, created.note.id)).body, /版本 2/)
})

test('note_history_cleared_when_note_removed', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '删除回收', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 1)
  assert.equal(await store.remove(book, created.note.id), true)
  const bookDir = (await readdir(root)).find(name => name.startsWith('三体-abcdef12'))!
  await assert.rejects(
    () => stat(join(root, bookDir, '.history', created.note.id)),
    (error: any) => error?.code === 'ENOENT',
  )
  const restored = await store.restore(book, created.note, created.body)
  assert.equal(restored.note.id, created.note.id)
  assert.deepEqual(await store.listHistory(book, created.note.id), [])
  assert.equal(await store.removeHistory(book, created.note.id, history[0].id), false)
})

test('note_history_remove_and_clear', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)

  const created = await store.create(book, { title: '清理', body: '版本 1' })
  await pause()
  await store.write(book, created.note.id, { body: '版本 2' })
  await pause()
  await store.write(book, created.note.id, { body: '版本 3' })

  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 2)
  assert.equal(await store.removeHistory(book, created.note.id, history[0].id), true)
  assert.equal((await store.listHistory(book, created.note.id)).length, 1)
  assert.equal(await store.removeHistory(book, created.note.id, '1234567890123-abcdef.md'), false)
  assert.equal(await store.clearHistory(book, created.note.id), 1)
  assert.equal((await store.listHistory(book, created.note.id)).length, 0)
  assert.match((await store.read(book, created.note.id)).body, /版本 3/)
})
