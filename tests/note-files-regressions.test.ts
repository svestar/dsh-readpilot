import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNoteFileStore, NoteFileError } from '../src/host/modules/notes/files/index.ts'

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
  await assert.rejects(
    () => store.readHistory(book, 'book', oldHistory[0].id),
    (error: any) => error?.code === 'history-not-found',
  )
  await assert.rejects(
    () => store.restoreHistory(book, 'book', oldHistory[0].id),
    (error: any) => error?.code === 'history-not-found',
  )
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
  for (const operation of [
    () => store.listHistory(book, created.note.id),
    () => store.write(book, created.note.id, { body: '第三版' }),
  ]) {
    await assert.rejects(operation, (error: any) => error instanceof NoteFileError && error.code === 'invalid-note')
  }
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
  await assert.rejects(
    () => secondStore.readHistory(book, second.note.id, history[0].id),
    (error: any) => error instanceof NoteFileError && error.code === 'invalid-note',
  )
  assert.equal(await secondStore.remove(book, second.note.id), true)
  await assert.rejects(() => stat(historyDir), (error: any) => error?.code === 'ENOENT')
  assert.deepEqual(await secondStore.list(book), [])
})

test('note_file_remove_keeps_note_when_history_cleanup_fails', async t => {
  const root = await makeRoot(t)
  let failCleanup = true
  const store = createNoteFileStore(root, {
    removeHistoryDir: async path => {
      if (failCleanup) throw Object.assign(new Error('busy'), { code: 'EPERM' })
      await rm(path, { recursive: true, force: true })
    },
  })
  const created = await store.create(book, { title: '删除顺序', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)

  await assert.rejects(
    () => store.remove(book, created.note.id),
    (error: any) => error instanceof NoteFileError && error.code === 'invalid-note',
  )
  assert.match((await store.read(book, created.note.id)).body, /版本 2/)
  assert.ok((await stat(notePath)).isFile())
  assert.ok((await stat(historyDir)).isDirectory())

  failCleanup = false
  assert.equal(await store.remove(book, created.note.id), true)
  await assert.rejects(() => stat(notePath), (error: any) => error?.code === 'ENOENT')
  await assert.rejects(() => stat(historyDir), (error: any) => error?.code === 'ENOENT')
  assert.deepEqual(await store.list(book), [])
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
