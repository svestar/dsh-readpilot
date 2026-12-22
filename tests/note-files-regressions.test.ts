import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNoteFileStore, NoteFileError, NOTES_MARKER } from '../src/host/modules/notes/files/index.ts'
import { duplicateLibrary } from './support/api-helpers.ts'

async function makeRoot(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-note-regressions-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

const book = { id: 'abcdef1234567890', title: '三体', path: 'E:/Books/三体.epub' }

async function bookDirOf(root: string): Promise<string> {
  const bookDir = (await readdir(root)).find(name => name.startsWith('三体-abcdef12'))
  assert.ok(bookDir)
  return join(root, bookDir)
}

async function stripDocId(path: string): Promise<void> {
  const raw = await readFile(path, 'utf8')
  assert.match(raw, /^docId: /m)
  await writeFile(path, raw.replace(/^docId: .*\n/m, ''), 'utf8')
}

test('note_file_orphan_history_not_bound_after_external_rebuild', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const old = await store.create(book, { kind: 'book', title: '整书笔记', body: '旧第一版' })
  await store.write(book, old.note.id, { body: '旧第二版' })
  const oldHistory = await store.listHistory(book, 'book')
  assert.equal(oldHistory.length, 1)
  const bookDir = await bookDirOf(root)
  const historyDir = join(bookDir, '.history', 'book')
  const notePath = join(bookDir, 'book.md')
  const legacy = '---\nid: book\nkind: book\ntitle: "整书笔记"\nbookId: abcdef1234567890\ncreated: 2000\nupdated: 2000\n---\n\n手写新笔记\n'
  await writeFile(notePath, legacy, 'utf8')

  assert.deepEqual(await store.listHistory(book, 'book'), [])
  await assert.rejects(() => store.readHistory(book, 'book', oldHistory[0].id), (error: any) => error?.code === 'history-not-found')
  await assert.rejects(() => store.restoreHistory(book, 'book', oldHistory[0].id), (error: any) => error?.code === 'history-not-found')
  await assert.rejects(() => stat(historyDir), (error: any) => error?.code === 'ENOENT')
  assert.match((await store.read(book, 'book')).body, /手写新笔记/)

  const written = await store.write(book, 'book', { body: '手写第二版' })
  assert.match(written.body, /手写第二版/)
  assert.doesNotMatch(await readFile(notePath, 'utf8'), /^docId: /m)
  const fresh = await store.listHistory(book, 'book')
  assert.equal(fresh.length, 1)
  assert.match((await store.readHistory(book, 'book', fresh[0].id)).body, /手写新笔记/)
})

test('note_file_prunes_history_without_note', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '外部删除', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const historyDir = join(bookDir, '.history', created.note.id)
  assert.ok((await stat(historyDir)).isDirectory())
  await rm(join(bookDir, created.note.fileName), { force: true })

  assert.deepEqual(await store.list(book), [])
  await assert.rejects(() => stat(historyDir), (error: any) => error?.code === 'ENOENT')
  assert.deepEqual(await readdir(join(bookDir, '.history')), [])
})

test('note_file_history_doc_errors_isolated_from_list_read_remove', async t => {
  const root = await makeRoot(t)
  let denyDoc = false
  const readText = async (path: string) => {
    if (denyDoc && path.endsWith('.doc')) throw Object.assign(new Error('denied'), { code: 'EACCES' })
    return readFile(path, 'utf8')
  }
  const store = createNoteFileStore(root, { readText })
  const created = await store.create(book, { title: '隔离', body: '第一版' })
  const other = await store.create(book, { title: '其余', body: '仍可列出' })
  await store.write(book, created.note.id, { body: '第二版' })
  const bookDir = await bookDirOf(root)
  await stripDocId(join(bookDir, created.note.fileName))
  denyDoc = true
  const listed = (await store.list(book)).map(note => note.id)
  assert.ok(listed.includes(created.note.id) && listed.includes(other.note.id))
  assert.match((await store.read(book, created.note.id)).body, /第二版/)
  const operations = [() => store.listHistory(book, created.note.id), () => store.write(book, created.note.id, { body: '第三版' })]
  for (const operation of operations) await assert.rejects(operation, (error: any) => error instanceof NoteFileError && error.code === 'invalid-note')
  assert.equal(await store.remove(book, created.note.id), true)
  assert.deepEqual((await store.list(book)).map(note => note.id), [other.note.id])
  await assert.rejects(() => stat(join(bookDir, '.history', created.note.id)), (error: any) => error?.code === 'ENOENT')

  const secondRoot = await makeRoot(t)
  const secondStore = createNoteFileStore(secondRoot)
  const second = await secondStore.create(book, { title: '目录绑定', body: '第一版' })
  await secondStore.write(book, second.note.id, { body: '第二版' })
  const secondBookDir = await bookDirOf(secondRoot)
  const history = await secondStore.listHistory(book, second.note.id)
  assert.equal(history.length, 1)
  await stripDocId(join(secondBookDir, second.note.fileName))
  const historyDir = join(secondBookDir, '.history', second.note.id)
  const docPath = join(historyDir, '.doc')
  await rm(docPath, { force: true })
  await mkdir(docPath)
  assert.deepEqual((await secondStore.list(book)).map(note => note.id), [second.note.id])
  assert.match((await secondStore.read(book, second.note.id)).body, /第二版/)
  await assert.rejects(() => secondStore.readHistory(book, second.note.id, history[0].id), (error: any) => error instanceof NoteFileError && error.code === 'invalid-note')
  assert.equal(await secondStore.remove(book, second.note.id), true)
  await assert.rejects(() => stat(historyDir), (error: any) => error?.code === 'ENOENT')
  assert.deepEqual(await secondStore.list(book), [])
})

test('note_file_remove_commits_when_history_cleanup_fails', async t => {
  const root = await makeRoot(t)
  let failCleanup = true
  const store = createNoteFileStore(root, {
    removeHistoryDir: async path => {
      if (failCleanup) throw Object.assign(new Error('busy'), { code: 'EPERM' })
      await rm(path, { recursive: true, force: true })
    },
  })
  const created = await store.create(book, { title: '删除提交', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)

  assert.equal(await store.remove(book, created.note.id), true)
  await assert.rejects(() => stat(notePath), (error: any) => error?.code === 'ENOENT')
  await assert.rejects(() => stat(historyDir), (error: any) => error?.code === 'ENOENT')
  assert.deepEqual(await store.list(book), [])
  assert.deepEqual((await readdir(join(bookDir, '.history'))).filter(name => name.includes('.removing-')), [])
  failCleanup = false
  const other = await store.create(book, { title: '重试', body: '仍可用' })
  assert.match((await store.read(book, other.note.id)).body, /仍可用/)
})

test('note_history_invalid_doc_marker_blocks_history_and_keeps_dir', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '损坏绑定', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 1)
  const bookDir = await bookDirOf(root)
  const historyDir = join(bookDir, '.history', created.note.id)
  const docPath = join(historyDir, '.doc')
  const validDocId = await readFile(docPath, 'utf8')

  for (const marker of ['', 'not-a-doc-id', validDocId.slice(0, 12)]) {
    await writeFile(docPath, marker, 'utf8')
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
    assert.ok((await readdir(historyDir)).includes(history[0].id))
    assert.equal(await readFile(docPath, 'utf8'), marker)
  }
  assert.match((await store.read(book, created.note.id)).body, /版本 2/)
})

test('note_history_writes_doc_marker_atomically', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '绑定写入', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const historyDir = join(bookDir, '.history', created.note.id)
  const names = await readdir(historyDir)
  assert.ok(names.includes('.doc'))
  assert.deepEqual(names.filter(name => name.includes('.tmp')), [])
  assert.match(await readFile(join(historyDir, '.doc'), 'utf8'), /^[0-9a-f]{16}$/)
})

test('note_file_note_read_failure_keeps_history_and_recovers', async t => {
  const root = await makeRoot(t)
  let failPath: string | null = null
  const readText = async (path: string) => {
    if (failPath && path === failPath) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
    return readFile(path, 'utf8')
  }
  const setup = createNoteFileStore(root)
  const target = await setup.create(book, { title: '瞬态失败', body: '版本 1' })
  const other = await setup.create(book, { title: '其余', body: '仍在' })
  await setup.write(book, target.note.id, { body: '版本 2' })
  const store = createNoteFileStore(root, { readText })
  const bookDir = await bookDirOf(root)
  failPath = join(bookDir, target.note.fileName)
  const historyDir = join(bookDir, '.history', target.note.id)
  assert.ok((await store.list(book)).some(note => note.id === other.note.id))
  assert.match((await store.read(book, other.note.id)).body, /仍在/)
  assert.ok((await stat(historyDir)).isDirectory())
  assert.ok((await readdir(historyDir)).some(name => name.endsWith('.md')))
  await assert.rejects(() => store.read(book, target.note.id), (error: any) => error instanceof NoteFileError)
  failPath = null
  assert.ok((await store.list(book)).some(note => note.id === target.note.id))
  const history = await store.listHistory(book, target.note.id)
  assert.equal(history.length, 1)
  assert.match((await store.readHistory(book, target.note.id, history[0].id)).body, /版本 1/)
})

test('note_file_doc_read_failure_recovery_keeps_history_and_doc_id', async t => {
  const root = await makeRoot(t)
  let failCode: string | null = null
  const readText = async (path: string) => {
    if (failCode && path.endsWith('.doc')) throw Object.assign(new Error('denied'), { code: failCode })
    return readFile(path, 'utf8')
  }
  const store = createNoteFileStore(root, { readText })
  const created = await store.create(book, { title: '绑定恢复', body: '版本 1' })
  const other = await store.create(book, { title: '其余笔记', body: '仍在' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const docId = /^docId: ([0-9a-f]{16})$/m.exec(await readFile(notePath, 'utf8'))![1]
  const historyDir = join(bookDir, '.history', created.note.id)
  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 1)
  await stripDocId(notePath)
  for (const code of ['EACCES', 'EBUSY']) {
    failCode = code
    const listed = (await store.list(book)).map(note => note.id)
    assert.ok(listed.includes(created.note.id) && listed.includes(other.note.id))
    assert.match((await store.read(book, created.note.id)).body, /版本 2/)
    await assert.rejects(() => store.listHistory(book, created.note.id), (error: any) => error instanceof NoteFileError && error.code === 'invalid-note')
    assert.ok((await readdir(historyDir)).includes(history[0].id))
  }
  failCode = null
  await store.list(book)
  assert.match((await store.write(book, created.note.id, { body: '版本 3' })).body, /版本 3/)
  assert.match(await readFile(notePath, 'utf8'), new RegExp(`^docId: ${docId}$`, 'm'))
  assert.equal(await readFile(join(historyDir, '.doc'), 'utf8'), docId)
  const after = await store.listHistory(book, created.note.id)
  assert.ok(after.some(entry => entry.id === history[0].id))
  assert.match((await store.readHistory(book, created.note.id, history[0].id)).body, /版本 1/)
})

test('note_file_snapshot_read_failure_keeps_history_and_recovers', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '快照失败', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)
  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 1)
  await stripDocId(notePath)
  const snapshotPath = join(historyDir, history[0].id)
  const backupPath = join(historyDir, 'backup.bin')
  await rename(snapshotPath, backupPath)
  await mkdir(snapshotPath)
  try {
    const listed = await store.list(book)
    assert.ok(listed.some(note => note.id === created.note.id))
    assert.match((await store.read(book, created.note.id)).body, /版本 2/)
    assert.ok((await stat(historyDir)).isDirectory())
    assert.ok((await stat(join(historyDir, '.doc'))).isFile())
    await assert.rejects(() => store.write(book, created.note.id, { body: '版本 3' }), (error: any) => error instanceof NoteFileError && error.code === 'invalid-note')
    assert.ok((await stat(historyDir)).isDirectory())
  } finally {
    await rm(snapshotPath, { recursive: true, force: true })
    await rename(backupPath, snapshotPath)
  }
  assert.ok((await store.list(book)).some(note => note.id === created.note.id))
  const after = await store.listHistory(book, created.note.id)
  assert.equal(after.length, 1)
  assert.match((await store.readHistory(book, created.note.id, after[0].id)).body, /版本 1/)
})

test('note_file_remove_failure_rolls_back_note_and_history', async t => {
  const root = await makeRoot(t)
  let failRemove = true
  const store = createNoteFileStore(root, {
    removeNoteFile: async path => {
      if (failRemove) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
      await rm(path, { force: true })
    },
  })
  const created = await store.create(book, { title: '删除回滚', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)
  await assert.rejects(() => store.remove(book, created.note.id), (error: any) => error instanceof NoteFileError && error.code === 'invalid-note')
  assert.match((await store.read(book, created.note.id)).body, /版本 2/)
  assert.ok((await stat(notePath)).isFile())
  assert.ok((await stat(historyDir)).isDirectory())
  assert.equal((await store.listHistory(book, created.note.id)).length, 1)
  assert.deepEqual((await readdir(bookDir)).filter(name => name.includes('.removing-')), [])
  assert.deepEqual((await readdir(join(bookDir, '.history'))).filter(name => name.includes('.removing-')), [])
  failRemove = false
  assert.equal(await store.remove(book, created.note.id), true)
  await assert.rejects(() => stat(notePath), (error: any) => error?.code === 'ENOENT')
  await assert.rejects(() => stat(historyDir), (error: any) => error?.code === 'ENOENT')
  assert.deepEqual((await readdir(join(bookDir, '.history'))).filter(name => name.includes('.removing-')), [])
  assert.deepEqual(await store.list(book), [])
})

test('note_file_legacy_history_rejects_same_id_new_note', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  await store.create(book, { kind: 'book', title: '整书笔记', body: '占位' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, 'book.md')
  const historyDir = join(bookDir, '.history', 'book')
  const legacy = '---\nid: book\nkind: book\ntitle: "整书笔记"\nbookId: abcdef1234567890\ncreated: 1000\nupdated: 1000\n---\n\n旧历史正文\n'
  const snapshotId = '1700000000000-abcdef.md'
  await mkdir(historyDir, { recursive: true })
  await writeFile(join(historyDir, snapshotId), legacy, 'utf8')
  const handwritten = '---\nid: book\nkind: book\ntitle: "整书笔记"\nbookId: abcdef1234567890\ncreated: 2000\nupdated: 2000\n---\n\n手写新正文\n'
  await writeFile(notePath, handwritten, 'utf8')
  const checkRejected = async (id: string) => {
    assert.deepEqual(await store.listHistory(book, 'book'), [])
    await assert.rejects(() => store.readHistory(book, 'book', id), (error: any) => error?.code === 'history-not-found')
    await assert.rejects(() => store.restoreHistory(book, 'book', id), (error: any) => error?.code === 'history-not-found')
    assert.equal(await store.removeHistory(book, 'book', id), false)
    assert.equal(await store.clearHistory(book, 'book'), 0)
  }
  await checkRejected(snapshotId)
  assert.match((await store.read(book, 'book')).body, /手写新正文/)
  await rm(join(historyDir, snapshotId))
  const bareId = '1700000000001-abcdef.md'
  await writeFile(join(historyDir, bareId), '无身份旧正文\n', 'utf8')
  await checkRejected(bareId)
  assert.match((await store.read(book, 'book')).body, /手写新正文/)
})

test('note_history_doc_atomic_write_failure_keeps_original_doc', async t => {
  const root = await makeRoot(t)
  let failRename = false
  const store = createNoteFileStore(root, {
    renameFile: async (from, to) => {
      if (failRename && to.endsWith('.doc')) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
      await rename(from, to)
    },
  })
  const created = await store.create(book, { title: '绑定原子写', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const historyDir = join(bookDir, '.history', created.note.id)
  const docPath = join(historyDir, '.doc')
  const notePath = join(bookDir, created.note.fileName)
  const docBefore = await readFile(docPath, 'utf8')
  const noteBefore = await readFile(notePath, 'utf8')
  await writeFile(notePath, noteBefore.replace(/^docId: .*$/m, 'docId: bbbbbbbbbbbbbbbb').replace('版本 2', '版本 2 外部'), 'utf8')
  failRename = true
  await assert.rejects(() => store.write(book, created.note.id, { body: '版本 3' }), (error: any) => error instanceof NoteFileError && error.code === 'invalid-note')
  assert.equal(await readFile(docPath, 'utf8'), docBefore)
  assert.match(await readFile(notePath, 'utf8'), /版本 2 外部/)
  assert.deepEqual((await readdir(historyDir)).filter(name => name.endsWith('.tmp')), [])
  assert.deepEqual(await store.listHistory(book, created.note.id), [])
  failRename = false
  assert.match((await store.write(book, created.note.id, { body: '版本 3' })).body, /版本 3/)
  assert.equal(await readFile(docPath, 'utf8'), 'bbbbbbbbbbbbbbbb')
  assert.deepEqual((await readdir(historyDir)).filter(name => name.endsWith('.tmp')), [])
  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 1)
  assert.match((await store.readHistory(book, created.note.id, history[0].id)).body, /版本 2 外部/)
})

test('note_files_empty_book_id_corrupt', async t => {
  const { library, api, copyPath, copy } = await duplicateLibrary(t)
  const root = join(library, 'notes')
  const dirName = `copy-${copy.id.slice(0, 8)}`
  await mkdir(join(root, dirName), { recursive: true })
  await writeFile(join(root, NOTES_MARKER), 'dsh-readpilot notes\n', 'utf8')
  await writeFile(join(root, dirName, '.book.json'), '{"version":1,"bookId":""}', 'utf8')
  const store = createNoteFileStore(root)
  const target = { id: copy.id, title: copy.title, path: copy.path }
  await assert.rejects(() => store.create(target, { title: '新笔记', body: '正文' }), (error: any) => error?.code === 'data-corrupt', '空 bookId 不得当成合法归属')
  await assert.rejects(() => api.deleteDuplicate({ bookId: copy.id }), (error: any) => error?.code === 'duplicate-has-data', '归属无效时不得删除副本')
  assert.ok((await stat(copyPath)).isFile(), '拒绝删除时保留副本文件')
  assert.deepEqual((await readdir(root)).filter(name => name !== NOTES_MARKER), [dirName], '不得新建第二个目录')
})

test('note_files_missing_meta_corrupt', async t => {
  const root = await makeRoot(t)
  await writeFile(join(root, NOTES_MARKER), 'dsh-readpilot notes\n', 'utf8')
  await mkdir(join(root, '三体-abcdef12'), { recursive: true })
  await mkdir(join(root, '我的资料'), { recursive: true })
  const store = createNoteFileStore(root)
  const other = { id: 'ffffffffffffffff', title: '别书' }
  await assert.rejects(() => store.create(book, { kind: 'book', title: '整书笔记', body: '正文' }), (error: any) => error?.code === 'data-corrupt', '缺归属文件不得当成没有笔记')
  await assert.rejects(() => store.list(book), (error: any) => error?.code === 'data-corrupt', '读列表同样不得当成没有笔记')
  assert.deepEqual(await store.listProbe(book), { records: [], certain: false }, '删除探测按有数据处理')
  assert.deepEqual(await store.listProbe(other), { records: [], certain: true }, '普通目录不得让无关书降级')
  assert.equal((await store.create(other, { title: '无关笔记', body: '正文' })).note.title, '无关笔记')
  assert.deepEqual((await readdir(root)).filter(name => name !== NOTES_MARKER).sort(), ['三体-abcdef12', '我的资料', '别书-ffffffff'].sort(), '普通目录原样保留')
})
