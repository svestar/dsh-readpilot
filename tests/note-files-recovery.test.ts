import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNoteFileStore, NoteFileError } from '../src/host/modules/notes/files/index.ts'

async function makeRoot(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-note-recovery-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

const book = { id: 'abcdef1234567890', title: '三体', path: 'E:/Books/三体.epub' }

async function bookDirOf(root: string): Promise<string> {
  const bookDir = (await readdir(root)).find(name => name.startsWith('三体-abcdef12'))
  assert.ok(bookDir)
  return join(root, bookDir)
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

test('note_history_new_doc_cleanup_failure_keeps_old_history_isolated', async t => {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  const created = await setup.create(book, { title: '代次切换', body: '版本 1' })
  await setup.write(book, created.note.id, { body: '版本 2' })
  const oldHistory = await setup.listHistory(book, created.note.id)
  assert.equal(oldHistory.length, 1)
  const oldSnapshotId = oldHistory[0].id
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)
  const oldDoc = await readFile(join(historyDir, '.doc'), 'utf8')
  const noteRaw = await readFile(notePath, 'utf8')
  assert.match(noteRaw, /^docId: /m)
  await writeFile(notePath, noteRaw.replace(/^docId: .*$/m, 'docId: bbbbbbbbbbbbbbbb'), 'utf8')

  let failCleanup = true
  const store = createNoteFileStore(root, {
    removeHistoryDir: async path => {
      if (failCleanup) throw Object.assign(new Error('locked'), { code: 'EPERM' })
      await rm(path, { recursive: true, force: true })
    },
  })
  assert.match((await store.write(book, created.note.id, { body: '版本 3' })).body, /版本 3/)
  assert.match((await store.read(book, created.note.id)).body, /版本 3/)
  assert.equal(await readFile(join(historyDir, '.doc'), 'utf8'), 'bbbbbbbbbbbbbbbb')
  assert.notEqual('bbbbbbbbbbbbbbbb', oldDoc)
  assert.deepEqual((await readdir(join(bookDir, '.history'))).filter(name => name.includes('.stale-')), [])
  assert.deepEqual((await readdir(historyDir)).filter(name => name === oldSnapshotId), [])
  const fresh = await store.listHistory(book, created.note.id)
  assert.equal(fresh.length, 1)
  assert.notEqual(fresh[0].id, oldSnapshotId)
  const snapshot = await store.readHistory(book, created.note.id, fresh[0].id)
  assert.match(snapshot.body, /版本 2/)
  assert.doesNotMatch(snapshot.body, /版本 1/)
  await assert.rejects(
    () => store.readHistory(book, created.note.id, oldSnapshotId),
    (error: any) => error?.code === 'history-not-found',
  )
  await assert.rejects(
    () => store.restoreHistory(book, created.note.id, oldSnapshotId),
    (error: any) => error?.code === 'history-not-found',
  )

  failCleanup = false
  assert.match((await store.write(book, created.note.id, { body: '版本 4' })).body, /版本 4/)
  const after = await store.listHistory(book, created.note.id)
  assert.equal(after.length, 2)
  const bodies: string[] = []
  for (const entry of after) {
    bodies.push((await store.readHistory(book, created.note.id, entry.id)).body)
  }
  assert.ok(bodies.some(body => /版本 3/.test(body)))
  assert.ok(bodies.some(body => /版本 2/.test(body)))
  assert.ok(bodies.every(body => !/版本 1/.test(body)))
})

test('note_history_hides_residual_old_snapshots_in_current_dir', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '残留快照', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const valid = await store.listHistory(book, created.note.id)
  assert.equal(valid.length, 1)
  const bookDir = await bookDirOf(root)
  const historyDir = join(bookDir, '.history', created.note.id)
  const noteRaw = await readFile(join(bookDir, created.note.fileName), 'utf8')
  const docId = /^docId: ([0-9a-f]{16})$/m.exec(noteRaw)![1]
  const staleDoc = docId === '0000000000000000' ? '1111111111111111' : '0000000000000000'
  const staleId = '1700000000000-abcdef.md'
  const staleRaw = `---\nid: ${created.note.id}\nkind: topic\ntitle: "残留"\nbookId: ${book.id}\ndocId: ${staleDoc}\ncreated: ${created.note.createdAt}\nupdated: 1\n---\n\n旧代次\n`
  await writeFile(join(historyDir, staleId), staleRaw, 'utf8')

  assert.deepEqual((await store.listHistory(book, created.note.id)).map(entry => entry.id), [valid[0].id])
  await assert.rejects(
    () => store.readHistory(book, created.note.id, staleId),
    (error: any) => error?.code === 'history-not-found',
  )
  await assert.rejects(
    () => store.restoreHistory(book, created.note.id, staleId),
    (error: any) => error?.code === 'history-not-found',
  )
  assert.equal(await store.removeHistory(book, created.note.id, staleId), false)
  assert.equal(await store.clearHistory(book, created.note.id), 1)
  assert.deepEqual(await store.listHistory(book, created.note.id), [])
  assert.ok((await stat(join(historyDir, staleId))).isFile())
  assert.match((await store.read(book, created.note.id)).body, /版本 2/)
})

test('note_file_remove_rollback_failure_reports_undo_failure', async t => {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  const created = await setup.create(book, { title: '回滚失败', body: '版本 1' })
  await setup.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)
  const history = await setup.listHistory(book, created.note.id)
  assert.equal(history.length, 1)

  const store = createNoteFileStore(root, {
    renameFile: async (from, to) => {
      if (to === historyDir) throw Object.assign(new Error('restore-busy'), { code: 'EBUSY' })
      await rename(from, to)
    },
    removeNoteFile: async () => {
      throw Object.assign(new Error('busy'), { code: 'EBUSY' })
    },
  })
  await assert.rejects(
    () => store.remove(book, created.note.id),
    (error: any) => {
      assert.ok(error instanceof NoteFileError)
      assert.equal(error.code, 'invalid-note')
      assert.match(error.message, /回滚失败/)
      assert.match(error.message, /恢复历史失败/)
      assert.ok(error.cause instanceof AggregateError)
      return true
    },
  )
  assert.match((await store.read(book, created.note.id)).body, /版本 2/)
  assert.ok((await stat(notePath)).isFile())
  await assert.rejects(() => stat(historyDir), (error: any) => error?.code === 'ENOENT')
  const trash = (await readdir(join(bookDir, '.history'))).filter(name => name.includes('.removing-'))
  assert.equal(trash.length, 1)
  assert.ok((await readdir(join(bookDir, '.history', trash[0]))).includes(history[0].id))
})

test('note_file_remove_concurrent_list_waits_and_keeps_history', async t => {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  const created = await setup.create(book, { title: '并发列表', body: '版本 1' })
  await setup.write(book, created.note.id, { body: '版本 2' })
  const history = await setup.listHistory(book, created.note.id)
  assert.equal(history.length, 1)
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)
  const entered = deferred()
  const gate = deferred()
  const store = createNoteFileStore(root, {
    renameFile: async (from, to) => {
      if (from === notePath && to.includes('.removing-')) {
        await rename(from, to)
        entered.resolve()
        await gate.promise
        return
      }
      if (from === historyDir && to.includes('.removing-')) {
        throw Object.assign(new Error('busy'), { code: 'EBUSY' })
      }
      await rename(from, to)
    },
  })
  let removeDone = false
  const removing = store.remove(book, created.note.id)
  removing.then(() => { removeDone = true }, () => { removeDone = true })
  await entered.promise
  let listDone = false
  let listDoneAfterRemove = false
  const listing = store.list(book).then(notes => {
    listDone = true
    listDoneAfterRemove = removeDone
    return notes
  })
  await new Promise(resolve => setImmediate(resolve))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(listDone, false)
  assert.equal(removeDone, false)
  gate.resolve()
  await assert.rejects(
    removing,
    (error: any) => error instanceof NoteFileError && error.code === 'invalid-note',
  )
  const notes = await listing
  assert.equal(listDoneAfterRemove, true)
  assert.ok(notes.some(note => note.id === created.note.id))
  const after = await store.listHistory(book, created.note.id)
  assert.equal(after.length, 1)
  assert.match((await store.readHistory(book, created.note.id, history[0].id)).body, /版本 1/)
})

test('note_file_remove_partial_history_cleanup_keeps_committed_state', async t => {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  const created = await setup.create(book, { title: '部分清理', body: '版本 1' })
  await setup.write(book, created.note.id, { body: '版本 2' })
  await setup.write(book, created.note.id, { body: '版本 3' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)
  const historyRoot = join(bookDir, '.history')
  let partialTotal = 0
  let partialDeleted = 0
  const store = createNoteFileStore(root, {
    removeHistoryDir: async path => {
      const names = (await readdir(path)).filter(name => name.endsWith('.md'))
      partialTotal = names.length
      if (names[0]) {
        await rm(join(path, names[0]))
        partialDeleted = 1
      }
      throw Object.assign(new Error('locked'), { code: 'EBUSY' })
    },
  })
  assert.equal(await store.remove(book, created.note.id), true)
  assert.ok(partialTotal >= 2)
  assert.equal(partialDeleted, 1)
  await assert.rejects(() => stat(notePath), (error: any) => error?.code === 'ENOENT')
  await assert.rejects(() => stat(historyDir), (error: any) => error?.code === 'ENOENT')
  assert.equal((await readdir(historyRoot)).filter(name => name.includes('.removing-')).length, 1)
  assert.deepEqual(await store.list(book), [])
  assert.deepEqual((await readdir(historyRoot)).filter(name => name.includes('.removing-')), [])
  await assert.rejects(
    () => store.listHistory(book, created.note.id),
    (error: any) => error?.code === 'note-not-found',
  )
  const restored = await store.restore(book, created.note, created.body)
  assert.equal(restored.note.id, created.note.id)
  assert.deepEqual(await store.listHistory(book, created.note.id), [])
})

test('note_history_legacy_skips_snapshot_removed_during_scan', async t => {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  const created = await setup.create(book, { title: '旧扫描', body: '版本 1' })
  await setup.write(book, created.note.id, { body: '版本 2' })
  await setup.write(book, created.note.id, { body: '版本 3' })
  const history = await setup.listHistory(book, created.note.id)
  assert.equal(history.length, 2)
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)
  await rm(join(historyDir, '.doc'), { force: true })
  const noteRaw = await readFile(notePath, 'utf8')
  await writeFile(notePath, noteRaw.replace(/^docId: .*\n/m, ''), 'utf8')
  const vanishedPath = join(historyDir, history[0].id)
  const surviving = history[1].id
  let deny = false
  const readText = async (path: string) => {
    if (path === vanishedPath) {
      if (deny) throw Object.assign(new Error('denied'), { code: 'EACCES' })
      throw Object.assign(new Error('gone'), { code: 'ENOENT' })
    }
    return readFile(path, 'utf8')
  }
  const store = createNoteFileStore(root, { readText })
  assert.deepEqual((await store.listHistory(book, created.note.id)).map(entry => entry.id), [surviving])
  await assert.rejects(
    () => store.readHistory(book, created.note.id, history[0].id),
    (error: any) => error?.code === 'history-not-found',
  )
  deny = true
  await assert.rejects(
    () => store.listHistory(book, created.note.id),
    (error: any) => error instanceof NoteFileError && error.code === 'invalid-note',
  )
})

type VisibleState = { root: string; bookDir: string; noteId: string; fileName: string; raw: string; historyDir: string }

// 可见笔记缺 docId、历史目录只剩 .doc：待恢复隐藏笔记与升级前快照都不应再阻断读写。
async function noteWithoutSnapshots(t: any): Promise<VisibleState> {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  const created = await setup.create(book, { title: '待恢复', body: '版本 1' })
  await setup.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const historyDir = join(bookDir, '.history', created.note.id)
  for (const name of await readdir(historyDir)) {
    if (name.endsWith('.md')) await rm(join(historyDir, name), { force: true })
  }
  const raw = await readFile(join(bookDir, created.note.fileName), 'utf8')
  await writeFile(join(bookDir, created.note.fileName), raw.replace(/^docId: .*\n/m, ''), 'utf8')
  return { root, bookDir, noteId: created.note.id, fileName: created.note.fileName, raw, historyDir }
}

// 恢复仍被占用：隐藏笔记留在书目录，模拟崩溃后待恢复状态。
function blockedRecovery(root: string) {
  return createNoteFileStore(root, {
    renameFile: async (from, to) => {
      if (from.includes('.removing-')) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
      await rename(from, to)
    },
  })
}

test('note_history_pending_hidden_note_of_other_id_keeps_visible_note_writable', async t => {
  const state = await noteWithoutSnapshots(t)
  const hidden = `---\nid: other-note\nkind: topic\ntitle: "别处"\nbookId: ${book.id}\ncreated: 1\nupdated: 1\n---\n\n别处正文\n`
  await writeFile(join(state.bookDir, '.removing-deadbeef.别处.md.tmp'), hidden, 'utf8')
  const store = blockedRecovery(state.root)
  assert.deepEqual((await store.list(book)).map(note => note.id), [state.noteId])
  assert.deepEqual(await store.listHistory(book, state.noteId), [])
  assert.equal(await store.clearHistory(book, state.noteId), 0)
  await assert.rejects(() => stat(state.historyDir), (error: any) => error?.code === 'ENOENT')
  assert.match((await store.write(book, state.noteId, { body: '版本 3' })).body, /版本 3/)
})

test('note_history_pending_hidden_note_with_same_id_keeps_history_dir', async t => {
  const state = await noteWithoutSnapshots(t)
  await writeFile(join(state.bookDir, `.removing-deadbeef.${state.fileName}.tmp`), state.raw, 'utf8')
  const store = blockedRecovery(state.root)
  assert.deepEqual((await store.list(book)).map(note => note.id), [state.noteId])
  assert.ok((await stat(state.historyDir)).isDirectory())
  assert.deepEqual(await store.listHistory(book, state.noteId), [])
  assert.match((await store.write(book, state.noteId, { body: '版本 3' })).body, /版本 3/)
})

test('note_history_unknown_hidden_note_owner_keeps_history_dir', async t => {
  const state = await noteWithoutSnapshots(t)
  await writeFile(join(state.bookDir, '.removing-cafebabe.md.tmp'), '无 front-matter 的隐藏笔记\n', 'utf8')
  const store = blockedRecovery(state.root)
  assert.deepEqual((await store.list(book)).map(note => note.id), [state.noteId])
  assert.ok((await stat(state.historyDir)).isDirectory())
  assert.deepEqual(await store.listHistory(book, state.noteId), [])
  assert.match((await store.read(book, state.noteId)).body, /版本 2/)
})

test('note_recovery_cleans_atomic_partial_leftovers', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '原子遗留', body: '版本 1' })
  const bookDir = await bookDirOf(root)
  const raw = await readFile(join(bookDir, created.note.fileName), 'utf8')
  const partial = join(bookDir, `.removing-deadbeef.${created.note.fileName}.tmp.1234.abcdef.partial`)
  await writeFile(partial, raw.replace(/^id: .*$/m, 'id: leftover-note'), 'utf8')
  await writeFile(join(bookDir, `.removing-beefcafe.${created.note.fileName}.tmp`), raw.replace(/^id: .*$/m, 'id: recovered-note'), 'utf8')

  const listed = (await store.list(book)).map(note => note.id).sort()
  assert.deepEqual(listed, [created.note.id, 'recovered-note'].sort())
  await assert.rejects(() => stat(partial), (error: any) => error?.code === 'ENOENT')
  assert.match((await store.read(book, 'recovered-note')).body, /版本 1/)
})

// 可见笔记缺 docId、历史目录绑定已失配且隐藏笔记仍待恢复时，写入不得暂存替换该目录。
test('note_history_kept_pending_history_survives_write_and_restore', async t => {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  const created = await setup.create(book, { title: '保留历史', body: '版本 1' })
  await setup.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyRoot = join(bookDir, '.history')
  const historyDir = join(historyRoot, created.note.id)
  const [snapshotId] = (await readdir(historyDir)).filter(name => name.endsWith('.md'))
  const snapshotRaw = await readFile(join(historyDir, snapshotId), 'utf8')
  const currentDoc = (await readFile(join(historyDir, '.doc'), 'utf8')).trim()
  const bound = currentDoc === 'bbbbbbbbbbbbbbbb' ? 'cccccccccccccccc' : 'bbbbbbbbbbbbbbbb'
  await writeFile(join(historyDir, '.doc'), bound, 'utf8')
  await writeFile(notePath, (await readFile(notePath, 'utf8')).replace(/^docId: .*\n/m, ''), 'utf8')
  await writeFile(join(bookDir, `.removing-deadbeef.${created.note.fileName}.tmp`), await readFile(notePath, 'utf8'), 'utf8')
  const store = blockedRecovery(root)
  const kept = async () => {
    assert.deepEqual((await readdir(historyDir)).filter(name => name.endsWith('.md')), [snapshotId])
    assert.equal(await readFile(join(historyDir, '.doc'), 'utf8'), bound)
    assert.equal(await readFile(join(historyDir, snapshotId), 'utf8'), snapshotRaw)
    assert.deepEqual((await readdir(historyRoot)).filter(name => name.includes('.stale-')), [])
    assert.deepEqual(await store.listHistory(book, created.note.id), [])
  }
  assert.match((await store.write(book, created.note.id, { body: '版本 3' })).body, /版本 3/)
  await kept()
  const [visible] = await store.list(book)
  assert.match((await store.restore(book, visible, '恢复正文')).body, /恢复正文/)
  await kept()
})
