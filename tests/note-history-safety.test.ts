import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNoteFileStore, NoteFileError } from '../src/host/modules/notes/files/index.ts'

async function makeRoot(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-note-safety-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

const book = { id: 'abcdef1234567890', title: '三体', path: 'E:/Books/三体.epub' }
const busy = (message = 'busy') => Object.assign(new Error(message), { code: 'EBUSY' })

async function bookDirOf(root: string): Promise<string> {
  const bookDir = (await readdir(root)).find(name => name.startsWith('三体-abcdef12'))
  assert.ok(bookDir)
  return join(root, bookDir)
}

function docIdOf(raw: string): string {
  const docId = /^docId: ([0-9a-f]{16})$/m.exec(raw)?.[1]
  assert.ok(docId)
  return docId
}

function otherDocId(docId: string): string {
  return docId === 'bbbbbbbbbbbbbbbb' ? 'cccccccccccccccc' : 'bbbbbbbbbbbbbbbb'
}

async function patchDocId(path: string, docId: string): Promise<string> {
  const raw = await readFile(path, 'utf8')
  await writeFile(path, raw.replace(/^docId: .*$/m, `docId: ${docId}`), 'utf8')
  return raw
}

test('note_history_missing_doc_id_residual_snapshot_is_hidden', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '缺代次残留', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const valid = await store.listHistory(book, created.note.id)
  assert.equal(valid.length, 1)
  const bookDir = await bookDirOf(root)
  const historyDir = join(bookDir, '.history', created.note.id)
  const noteRaw = await readFile(join(bookDir, created.note.fileName), 'utf8')
  assert.match(noteRaw, /^docId: [0-9a-f]{16}$/m)
  const residualId = '1700000000001-abcdef.md'
  const residualRaw = `---\nid: ${created.note.id}\nkind: topic\ntitle: "残留"\nbookId: ${book.id}\ncreated: ${created.note.createdAt}\nupdated: 1\n---\n\n旧代次正文\n`
  await writeFile(join(historyDir, residualId), residualRaw, 'utf8')

  assert.deepEqual((await store.listHistory(book, created.note.id)).map(entry => entry.id), [valid[0].id])
  await assert.rejects(
    () => store.readHistory(book, created.note.id, residualId),
    (error: any) => error?.code === 'history-not-found',
  )
  await assert.rejects(
    () => store.restoreHistory(book, created.note.id, residualId),
    (error: any) => error?.code === 'history-not-found',
  )
  assert.equal(await store.removeHistory(book, created.note.id, residualId), false)
  assert.equal(await store.clearHistory(book, created.note.id), 1)
  assert.ok((await stat(join(historyDir, residualId))).isFile())
  assert.match((await store.read(book, created.note.id)).body, /版本 2/)
})

test('note_history_new_snapshot_normalizes_missing_doc_id', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '规范化代次', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)
  const docId = docIdOf(await readFile(notePath, 'utf8'))
  await writeFile(notePath, (await readFile(notePath, 'utf8')).replace(/^docId: .*\n/m, ''), 'utf8')

  const written = await store.write(book, created.note.id, { body: '版本 3' })
  assert.match(written.body, /版本 3/)
  const snapshotNames = (await readdir(historyDir)).filter(name => name.endsWith('.md'))
  assert.equal(snapshotNames.length, 2)
  for (const name of snapshotNames) {
    assert.match(await readFile(join(historyDir, name), 'utf8'), new RegExp(`^docId: ${docId}$`, 'm'))
  }
  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 2)
  const bodies: string[] = []
  for (const entry of history) {
    bodies.push((await store.readHistory(book, created.note.id, entry.id)).body)
  }
  assert.ok(bodies.some(body => /版本 1/.test(body)))
  assert.ok(bodies.some(body => /版本 2/.test(body)))
  const restored = await store.restoreHistory(book, created.note.id, history[history.length - 1].id)
  assert.match(restored.body, /版本 1/)
  assert.match(await readFile(notePath, 'utf8'), new RegExp(`^docId: ${docId}$`, 'm'))
})

test('note_file_invalid_book_id_rejects_asynchronously', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '合法', body: '正文' })
  const bad = { id: '../bad', title: '非法', path: '' }
  const calls: Array<() => Promise<unknown>> = [
    () => store.list(bad),
    () => store.read(bad, created.note.id),
    () => store.create(bad, { title: '新', body: '正文' }),
    () => store.write(bad, created.note.id, { body: '修改' }),
    () => store.remove(bad, created.note.id),
    () => store.restore(bad, created.note, created.body),
    () => store.listHistory(bad, created.note.id),
    () => store.readHistory(bad, created.note.id, '1700000000000-abcdef.md'),
    () => store.restoreHistory(bad, created.note.id, '1700000000000-abcdef.md'),
    () => store.removeHistory(bad, created.note.id, '1700000000000-abcdef.md'),
    () => store.clearHistory(bad, created.note.id),
  ]
  const pending: Promise<unknown>[] = []
  for (const call of calls) {
    let promise: Promise<unknown> | undefined
    assert.doesNotThrow(() => { promise = call() })
    pending.push(promise!)
  }
  const results = await Promise.allSettled(pending)
  for (const result of results) {
    assert.equal(result.status, 'rejected')
    const reason = (result as PromiseRejectedResult).reason
    assert.ok(reason instanceof NoteFileError)
    assert.equal(reason.code, 'invalid-book')
  }
})

type RollbackState = {
  root: string
  bookDir: string
  notePath: string
  historyDir: string
  noteId: string
  snapshotId: string
}

async function failedRemovalState(t: any, mode: 'hidden-note' | 'hidden-history'): Promise<RollbackState> {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  const created = await setup.create(book, { title: '回滚恢复', body: '版本 1' })
  await setup.write(book, created.note.id, { body: '版本 2' })
  const history = await setup.listHistory(book, created.note.id)
  assert.equal(history.length, 1)
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)
  const store = createNoteFileStore(root, {
    removeNoteFile: async () => { throw busy() },
    renameFile: async (from, to) => {
      if (mode === 'hidden-note' && from.includes('.removing-') && to === notePath) throw busy('restore-note')
      if (mode === 'hidden-history' && to === historyDir) throw busy('restore-history')
      await rename(from, to)
    },
  })
  await assert.rejects(
    () => store.remove(book, created.note.id),
    (error: any) => {
      assert.ok(error instanceof NoteFileError)
      assert.equal(error.code, 'invalid-note')
      assert.match(error.message, /回滚失败：/)
      assert.ok(error.cause instanceof AggregateError)
      return true
    },
  )
  return { root, bookDir, notePath, historyDir, noteId: created.note.id, snapshotId: history[0].id }
}

test('note_file_remove_rollback_recovers_hidden_note_and_keeps_history', async t => {
  const state = await failedRemovalState(t, 'hidden-note')
  assert.ok((await stat(state.historyDir)).isDirectory())
  assert.equal((await readdir(state.bookDir)).filter(name => name.includes('.removing-')).length, 1)
  await assert.rejects(() => stat(state.notePath), (error: any) => error?.code === 'ENOENT')

  const store = createNoteFileStore(state.root)
  const listed = await store.list(book)
  assert.deepEqual(listed.map(note => note.id), [state.noteId])
  assert.match((await store.read(book, state.noteId)).body, /版本 2/)
  const history = await store.listHistory(book, state.noteId)
  assert.deepEqual(history.map(entry => entry.id), [state.snapshotId])
  assert.match((await store.readHistory(book, state.noteId, state.snapshotId)).body, /版本 1/)
  assert.deepEqual((await readdir(state.bookDir)).filter(name => name.includes('.removing-')), [])
})

test('note_file_remove_rollback_restores_hidden_history', async t => {
  const state = await failedRemovalState(t, 'hidden-history')
  assert.ok((await stat(state.notePath)).isFile())
  await assert.rejects(() => stat(state.historyDir), (error: any) => error?.code === 'ENOENT')
  assert.equal((await readdir(join(state.bookDir, '.history'))).filter(name => name.includes('.removing-')).length, 1)

  const store = createNoteFileStore(state.root)
  const listed = await store.list(book)
  assert.deepEqual(listed.map(note => note.id), [state.noteId])
  assert.ok((await stat(state.historyDir)).isDirectory())
  assert.deepEqual((await readdir(join(state.bookDir, '.history'))).filter(name => name.includes('.removing-')), [])
  const history = await store.listHistory(book, state.noteId)
  assert.deepEqual(history.map(entry => entry.id), [state.snapshotId])
  assert.match((await store.readHistory(book, state.noteId, state.snapshotId)).body, /版本 1/)
  assert.match((await store.read(book, state.noteId)).body, /版本 2/)
})

test('note_file_pending_hidden_note_keeps_history_until_recovered', async t => {
  const state = await failedRemovalState(t, 'hidden-note')
  const blocked = createNoteFileStore(state.root, {
    renameFile: async (from, to) => {
      if (from.includes('.removing-') && to === state.notePath) throw busy('still-busy')
      await rename(from, to)
    },
  })
  assert.deepEqual(await blocked.list(book), [])
  assert.ok((await stat(state.historyDir)).isDirectory())
  assert.ok((await readdir(state.historyDir)).includes(state.snapshotId))
  assert.equal((await readdir(state.bookDir)).filter(name => name.includes('.removing-')).length, 1)

  const store = createNoteFileStore(state.root)
  assert.deepEqual((await store.list(book)).map(note => note.id), [state.noteId])
  assert.deepEqual((await store.listHistory(book, state.noteId)).map(entry => entry.id), [state.snapshotId])
  assert.match((await store.readHistory(book, state.noteId, state.snapshotId)).body, /版本 1/)
})

test('note_file_reused_book_id_reclaims_committed_history_garbage', async t => {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  await setup.create(book, { kind: 'book', title: '整书笔记', body: '版本 1' })
  await setup.write(book, 'book', { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, 'book.md')
  const oldDocId = docIdOf(await readFile(notePath, 'utf8'))
  await patchDocId(notePath, otherDocId(oldDocId))
  const failing = createNoteFileStore(root, {
    removeHistoryDir: async () => { throw busy('locked') },
  })
  assert.match((await failing.write(book, 'book', { title: '整书笔记', body: '版本 3' })).body, /版本 3/)
  const historyRoot = join(bookDir, '.history')
  assert.equal(await failing.remove(book, 'book'), true)
  assert.deepEqual((await readdir(historyRoot)).filter(name => name.includes('.removing-')).length, 1)

  const recreated = await failing.create(book, { kind: 'book', title: '整书笔记', body: '新总览' })
  assert.equal(recreated.note.id, 'book')
  const staleDir = join(historyRoot, 'book.stale-deadbeef')
  await mkdir(staleDir, { recursive: true })
  await writeFile(
    join(staleDir, '1700000000000-abcdef.md'),
    `---\nid: book\nkind: book\ntitle: "旧"\nbookId: ${book.id}\ncreated: 1\nupdated: 1\n---\n\n旧快照\n`,
    'utf8',
  )
  assert.deepEqual((await failing.list(book)).map(note => note.id), ['book'])
  assert.deepEqual(
    (await readdir(historyRoot)).filter(name => name.includes('.stale-') || name.includes('.removing-')),
    [],
  )
  assert.deepEqual(await failing.listHistory(book, 'book'), [])
  assert.match((await failing.read(book, 'book')).body, /新总览/)
})

test('note_history_partial_old_cleanup_keeps_new_history_and_reclaims_garbage', async t => {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  const created = await setup.create(book, { title: '部分旧清理', body: '版本 1' })
  await setup.write(book, created.note.id, { body: '版本 2' })
  await setup.write(book, created.note.id, { body: '版本 3' })
  const oldHistory = await setup.listHistory(book, created.note.id)
  assert.equal(oldHistory.length, 2)
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyRoot = join(bookDir, '.history')
  const historyDir = join(historyRoot, created.note.id)
  const oldDocId = docIdOf(await readFile(notePath, 'utf8'))
  const nextDocId = otherDocId(oldDocId)
  await patchDocId(notePath, nextDocId)
  let deleteCount = 0
  let cleanupPath = ''
  const store = createNoteFileStore(root, {
    removeHistoryDir: async path => {
      cleanupPath = path
      const names = (await readdir(path)).filter(name => name.endsWith('.md'))
      if (names[0]) {
        await rm(join(path, names[0]))
        deleteCount += 1
      }
      throw busy('locked')
    },
  })
  assert.match((await store.write(book, created.note.id, { body: '版本 4' })).body, /版本 4/)
  assert.equal(deleteCount, 1)
  assert.ok(cleanupPath.includes('.stale-'))
  assert.equal(await readFile(join(historyDir, '.doc'), 'utf8'), nextDocId)
  const fresh = await store.listHistory(book, created.note.id)
  assert.equal(fresh.length, 1)
  assert.match((await store.readHistory(book, created.note.id, fresh[0].id)).body, /版本 3/)
  for (const entry of oldHistory) {
    await assert.rejects(
      () => store.readHistory(book, created.note.id, entry.id),
      (error: any) => error?.code === 'history-not-found',
    )
  }
  assert.deepEqual((await readdir(historyRoot)).filter(name => name.includes('.stale-')), [])
  assert.equal((await store.listHistory(book, created.note.id)).length, 1)
  assert.match((await store.readHistory(book, created.note.id, fresh[0].id)).body, /版本 3/)
})

test('note_history_rollback_failure_marks_error_and_preserves_old_snapshots', async t => {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  const created = await setup.create(book, { title: '回滚标记', body: '版本 1' })
  await setup.write(book, created.note.id, { body: '版本 2' })
  const oldHistory = await setup.listHistory(book, created.note.id)
  assert.equal(oldHistory.length, 1)
  const oldId = oldHistory[0].id
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyRoot = join(bookDir, '.history')
  const historyDir = join(historyRoot, created.note.id)
  const oldDocId = docIdOf(await readFile(notePath, 'utf8'))
  const nextDocId = otherDocId(oldDocId)
  await patchDocId(notePath, nextDocId)
  const store = createNoteFileStore(root, {
    renameFile: async (from, to) => {
      if (to.endsWith('.doc')) throw busy('doc')
      if (from.includes('.stale-') && to === historyDir) throw busy('restore-old')
      await rename(from, to)
    },
    removeHistoryDir: async () => { throw busy('cleanup-new') },
  })
  await assert.rejects(
    () => store.write(book, created.note.id, { body: '版本 3' }),
    (error: any) => {
      assert.ok(error instanceof NoteFileError)
      assert.equal(error.code, 'invalid-note')
      assert.match(error.message, /回滚失败：/)
      assert.match(error.message, /清理新历史失败/)
      assert.match(error.message, /恢复旧历史失败/)
      assert.ok(error.cause instanceof AggregateError)
      return true
    },
  )
  assert.match(await readFile(notePath, 'utf8'), /版本 2/)
  const stale = (await readdir(historyRoot)).find(name => name.includes('.stale-'))
  assert.ok(stale)
  assert.equal(await readFile(join(historyRoot, stale!, '.doc'), 'utf8'), oldDocId)
  assert.ok((await readdir(join(historyRoot, stale!))).includes(oldId))

  const normal = createNoteFileStore(root)
  assert.deepEqual((await normal.list(book)).map(note => note.id), [created.note.id])
  assert.deepEqual((await readdir(historyRoot)).filter(name => name.includes('.stale-')), [])
  assert.equal(await readFile(join(historyDir, '.doc'), 'utf8'), oldDocId)
  assert.ok((await stat(join(historyDir, oldId))).isFile())
  assert.deepEqual(await normal.listHistory(book, created.note.id), [])

  const patched = await readFile(notePath, 'utf8')
  await writeFile(notePath, patched.replace(/^docId: .*$/m, `docId: ${oldDocId}`), 'utf8')
  const verifier = createNoteFileStore(root)
  const recovered = await verifier.listHistory(book, created.note.id)
  assert.deepEqual(recovered.map(entry => entry.id), [oldId])
  assert.match((await verifier.readHistory(book, created.note.id, oldId)).body, /版本 1/)
})

test('note_history_legacy_only_snapshots_keep_visible_note_writable', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '升级前快照', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)
  const docId = docIdOf(await readFile(notePath, 'utf8'))
  const [legacyId] = (await readdir(historyDir)).filter(name => name.endsWith('.md'))
  const legacyPath = join(historyDir, legacyId)
  await writeFile(legacyPath, (await readFile(legacyPath, 'utf8')).replace(/^docId: .*\n/m, ''), 'utf8')
  await writeFile(notePath, (await readFile(notePath, 'utf8')).replace(/^docId: .*\n/m, ''), 'utf8')

  assert.deepEqual(await store.listHistory(book, created.note.id), [])
  assert.equal(await store.clearHistory(book, created.note.id), 0)
  assert.match((await store.write(book, created.note.id, { body: '版本 3' })).body, /版本 3/)
  assert.match(await readFile(notePath, 'utf8'), new RegExp(`^docId: ${docId}$`, 'm'))
  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 1)
  assert.match((await store.readHistory(book, created.note.id, history[0].id)).body, /版本 2/)
  assert.doesNotMatch(await readFile(legacyPath, 'utf8'), /^docId: /m)
})
