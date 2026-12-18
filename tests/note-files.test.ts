import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNoteFileStore, NOTES_MARKER } from '../src/host/modules/notes/files/index.ts'
import { atomicWrite } from '../src/host/modules/notes/files/paths.ts'
import { externalOpenCommand } from '../src/host/modules/notes/files/open.ts'

async function makeRoot(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-notes-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

const book = { id: 'abcdef1234567890', title: '三体', path: 'E:/Books/三体.epub' }

test('note_file_create_and_list', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)

  const created = await store.create(book, { title: '权力结构', body: '# 权力\n\n黑暗森林。' })
  assert.equal(created.note.kind, 'topic')
  assert.equal(created.note.title, '权力结构')
  assert.match(created.body, /黑暗森林/)

  assert.ok((await stat(join(root, NOTES_MARKER))).isFile())
  const dirs = await readdir(root)
  const bookDir = dirs.find(name => name.startsWith('三体-abcdef12'))
  assert.ok(bookDir)
  const raw = await readFile(join(root, bookDir!, '权力结构.md'), 'utf8')
  assert.match(raw, /^---\n/)
  assert.match(raw, /kind: topic/)
  assert.match(raw, /bookId: abcdef1234567890/)

  const listed = await store.list(book)
  assert.equal(listed.length, 1)
  assert.equal(listed[0].id, created.note.id)
  assert.equal(listed[0].hash, created.hash)
})

test('note_file_write_conflict_and_history', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '人物', body: '罗辑' })

  const updated = await store.write(book, created.note.id, {
    title: '人物',
    body: '罗辑与章北海',
    baseHash: created.hash,
  })
  assert.match(updated.body, /章北海/)
  assert.notEqual(updated.hash, created.hash)

  await assert.rejects(
    () => store.write(book, created.note.id, { body: '覆盖', baseHash: created.hash }),
    (error: any) => error?.code === 'note-conflict',
  )

  const dirs = await readdir(root)
  const bookDir = dirs.find(name => name.startsWith('三体-abcdef12'))!
  const history = await readdir(join(root, bookDir, '.history', created.note.id))
  assert.ok(history.some(name => name.endsWith('.md')))

  const read = await store.read(book, created.note.id)
  assert.match(read.body, /章北海/)
  assert.equal(read.hash, updated.hash)
})

test('note_file_book_note_and_remove', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)

  const bookNote = await store.create(book, { kind: 'book', title: '整书笔记', body: '总览' })
  assert.equal(bookNote.note.kind, 'book')
  assert.equal(bookNote.note.fileName, 'book.md')

  await assert.rejects(
    () => store.create(book, { kind: 'book', title: '整书笔记', body: 'again' }),
    (error: any) => error?.code === 'note-exists',
  )

  const listed = await store.list(book)
  assert.equal(listed.length, 1)
  assert.equal(listed[0].kind, 'book')

  assert.equal(await store.remove(book, bookNote.note.id), true)
  assert.equal((await store.list(book)).length, 0)
})

test('note_file_title_sanitized', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)

  const created = await store.create(book, { title: '../evil:name', body: 'safe' })
  assert.equal(created.note.kind, 'topic')
  const dirs = await readdir(root)
  const bookDir = dirs.find(name => name.startsWith('三体-abcdef12'))!
  const files = await readdir(join(root, bookDir))
  assert.ok(files.includes('evil-name.md'), files.join(','))
  assert.equal(files.includes('..'), false)
})

test('note_file_concurrent_create_uses_distinct_names', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)

  const [first, second] = await Promise.all([
    store.create(book, { title: '同名', body: '正文 A' }),
    store.create(book, { title: '同名', body: '正文 B' }),
  ])
  assert.notEqual(first.note.id, second.note.id)
  assert.notEqual(first.note.fileName, second.note.fileName)
  const listed = await store.list(book)
  assert.equal(listed.length, 2)
  assert.match((await store.read(book, first.note.id)).body, /正文 A/)
  assert.match((await store.read(book, second.note.id)).body, /正文 B/)

  const results = await Promise.allSettled([
    store.create(book, { kind: 'book', title: '整书笔记', body: '甲' }),
    store.create(book, { kind: 'book', title: '整书笔记', body: '乙' }),
  ])
  const fulfilled = results.filter(result => result.status === 'fulfilled')
  const rejected = results.filter(result => result.status === 'rejected') as PromiseRejectedResult[]
  assert.equal(fulfilled.length, 1)
  assert.equal(rejected.length, 1)
  assert.equal(rejected[0].reason?.code, 'note-exists')
})

test('note_file_concurrent_write_conflicts_on_stale_hash', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '并发', body: '初始' })

  const results = await Promise.allSettled([
    store.write(book, created.note.id, { body: '版本甲', baseHash: created.hash }),
    store.write(book, created.note.id, { body: '版本乙', baseHash: created.hash }),
  ])
  const fulfilled = results.filter(result => result.status === 'fulfilled')
  const rejected = results.filter(result => result.status === 'rejected') as PromiseRejectedResult[]
  assert.equal(fulfilled.length, 1)
  assert.equal(rejected.length, 1)
  assert.equal(rejected[0].reason?.code, 'note-conflict')
  const final = await store.read(book, created.note.id)
  assert.equal(final.body, fulfilled[0].value.body)
})

test('note_file_restore_rejects_occupied_name', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '恢复', body: '旧正文' })

  assert.equal(await store.remove(book, created.note.id), true)
  const occupied = await store.create(book, { title: '恢复', body: '新正文' })
  assert.equal(occupied.note.fileName, created.note.fileName)

  await assert.rejects(
    () => store.restore(book, created.note, created.body),
    (error: any) => error?.code === 'note-exists',
  )
  assert.match((await store.read(book, occupied.note.id)).body, /新正文/)
})

test('note_file_restore_rejects_recreated_book_note', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const realNow = Date.now
  let now = realNow()
  Date.now = () => now
  t.after(() => { Date.now = realNow })

  const old = await store.create(book, { kind: 'book', title: '整书笔记', body: '旧总览' })
  assert.equal(old.note.id, 'book')
  assert.equal(await store.remove(book, old.note.id), true)
  now += 1000
  const recreated = await store.create(book, { kind: 'book', title: '整书笔记', body: '新总览' })
  assert.equal(recreated.note.id, 'book')
  assert.notEqual(recreated.note.createdAt, old.note.createdAt)

  await assert.rejects(
    () => store.restore(book, old.note, old.body),
    (error: any) => error?.code === 'note-exists',
  )
  const listed = await store.list(book)
  assert.equal(listed.length, 1)
  assert.equal(listed[0].id, 'book')
  assert.match((await store.read(book, 'book')).body, /新总览/)
  assert.equal((await store.listHistory(book, 'book')).length, 0)
})

test('note_file_restore_rejects_same_millisecond_recreated_book_note', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const realNow = Date.now
  const fixed = realNow()
  Date.now = () => fixed
  t.after(() => { Date.now = realNow })

  const old = await store.create(book, { kind: 'book', title: '整书笔记', body: '旧总览' })
  assert.equal(await store.remove(book, 'book'), true)
  const recreated = await store.create(book, { kind: 'book', title: '整书笔记', body: '新总览' })
  assert.equal(recreated.note.createdAt, old.note.createdAt)
  assert.notEqual(recreated.hash, old.hash)

  await assert.rejects(
    () => store.restore(book, old.note, old.body),
    (error: any) => error?.code === 'note-exists',
  )
  assert.equal((await store.list(book)).length, 1)
  assert.match((await store.read(book, 'book')).body, /新总览/)
})

test('note_file_legacy_front_matter_keeps_history_and_restore', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  await store.create(book, { kind: 'book', title: '整书笔记', body: '占位' })
  const bookDir = (await readdir(root)).find(name => name.startsWith('三体-abcdef12'))!
  const legacy = '---\nid: book\nkind: book\ntitle: "整书笔记"\nbookId: abcdef1234567890\ncreated: 1000\nupdated: 1000\n---\n\n旧版正文\n'
  await writeFile(join(root, bookDir, 'book.md'), legacy, 'utf8')
  const historyDir = join(root, bookDir, '.history', 'book')
  await mkdir(historyDir, { recursive: true })
  const snapshotId = '1700000000000-abcdef.md'
  await writeFile(join(historyDir, snapshotId), legacy, 'utf8')

  const read = await store.read(book, 'book')
  assert.equal(read.note.id, 'book')
  assert.deepEqual((await store.listHistory(book, 'book')).map(entry => entry.id), [snapshotId])
  await store.write(book, 'book', { body: '新版正文' })
  const history = await store.listHistory(book, 'book')
  assert.equal(history.length, 2)
  assert.ok(history.some(entry => entry.id === snapshotId))
  assert.equal(await store.remove(book, 'book'), true)
  const restored = await store.restore(book, read.note, read.body)
  assert.match(restored.body, /旧版正文/)
  assert.match((await store.read(book, 'book')).body, /旧版正文/)
})

test('note_file_recovers_doc_id_from_history_binding', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '剥离代次', body: '第一版' })
  const bookDir = (await readdir(root)).find(name => name.startsWith('三体-abcdef12'))!
  const path = join(root, bookDir, created.note.fileName)
  const snapshot = await store.read(book, created.note.id)
  const docId = /^docId: ([0-9a-f]{16})$/m.exec(await readFile(path, 'utf8'))![1]
  await store.write(book, created.note.id, { body: '第二版' })
  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 1)
  const snapshotId = history[0].id
  const stripDocId = async () => {
    const raw = await readFile(path, 'utf8')
    assert.match(raw, /^docId: /m)
    await writeFile(path, raw.replace(/^docId: .*\n/m, ''), 'utf8')
  }

  await stripDocId()
  assert.match((await store.read(book, created.note.id)).body, /第二版/)
  assert.deepEqual((await store.listHistory(book, created.note.id)).map(entry => entry.id), [snapshotId])
  assert.match((await store.readHistory(book, created.note.id, snapshotId)).body, /第一版/)
  assert.match((await store.restoreHistory(book, created.note.id, snapshotId)).body, /第一版/)
  assert.match(await readFile(path, 'utf8'), new RegExp(`^docId: ${docId}$`, 'm'))

  await stripDocId()
  assert.match((await store.restore(book, snapshot.note, snapshot.body)).body, /第一版/)
  assert.match(await readFile(path, 'utf8'), new RegExp(`^docId: ${docId}$`, 'm'))

  await stripDocId()
  const renamedRaw = (await readFile(path, 'utf8')).replace(/^title: .*$/m, 'title: 外部改名')
  await writeFile(path, renamedRaw, 'utf8')
  assert.ok((await store.listHistory(book, created.note.id)).some(entry => entry.id === snapshotId))
  assert.match((await store.write(book, created.note.id, { body: '第三版' })).body, /第三版/)
  assert.match(await readFile(path, 'utf8'), new RegExp(`^docId: ${docId}$`, 'm'))
  const after = await store.listHistory(book, created.note.id)
  assert.ok(after.some(entry => entry.id === snapshotId))
  assert.ok(after.length >= 3)
  assert.equal(await readFile(join(root, bookDir, '.history', created.note.id, '.doc'), 'utf8'), docId)
})

test('note_file_atomic_write_cleans_temp_after_failed_rename', async t => {
  const root = await makeRoot(t)
  const target = join(root, 'note.md')
  await mkdir(target)
  await assert.rejects(() => atomicWrite(target, '内容'))
  assert.deepEqual((await readdir(root)).filter(name => name.endsWith('.tmp')), [])
  await rm(target, { recursive: true, force: true })
  await atomicWrite(target, '内容')
  assert.equal(await readFile(target, 'utf8'), '内容')
})

test('note_file_restore_after_title_rename_keeps_single_id_and_history', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '旧标题', body: '旧正文' })
  const snapshot = await store.read(book, created.note.id)
  const renamed = await store.write(book, created.note.id, { title: '新标题', body: '新正文' })
  assert.equal(renamed.note.fileName, '新标题.md')
  assert.equal(renamed.note.id, created.note.id)

  const restored = await store.restore(book, snapshot.note, snapshot.body)
  assert.equal(restored.note.id, created.note.id)
  assert.equal(restored.note.fileName, '旧标题.md')
  assert.equal(restored.note.title, '旧标题')
  assert.match(restored.body, /旧正文/)

  const listed = await store.list(book)
  assert.equal(listed.length, 1)
  assert.equal(listed[0].id, created.note.id)
  const history = await store.listHistory(book, created.note.id)
  assert.equal(history.length, 2)
  const bodies: string[] = []
  for (const entry of history) {
    bodies.push((await store.readHistory(book, created.note.id, entry.id)).body)
  }
  assert.ok(bodies.some(body => /新正文/.test(body)))
  assert.ok(bodies.some(body => /旧正文/.test(body)))
})

test('note_file_restore_rejects_name_occupied_after_title_rename', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '重命名', body: '旧正文' })
  const snapshot = await store.read(book, created.note.id)
  await store.write(book, created.note.id, { title: '新标题', body: '改名后正文' })
  const other = await store.create(book, { title: '重命名', body: '另一篇' })
  assert.equal(other.note.fileName, snapshot.note.fileName)
  assert.notEqual(other.note.id, created.note.id)

  await assert.rejects(
    () => store.restore(book, snapshot.note, snapshot.body),
    (error: any) => error?.code === 'note-exists',
  )
  const listed = await store.list(book)
  assert.equal(listed.length, 2)
  assert.ok(listed.some(note => note.id === created.note.id && note.fileName === '新标题.md'))
  assert.match((await store.read(book, other.note.id)).body, /另一篇/)
})

test('note_file_restore_writes_when_name_free', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '空闲', body: '可恢复' })

  assert.equal(await store.remove(book, created.note.id), true)
  const restored = await store.restore(book, created.note, created.body)
  assert.equal(restored.note.id, created.note.id)
  assert.equal(restored.note.fileName, created.note.fileName)
  assert.match(restored.body, /可恢复/)
})

test('note_file_reserved_name_with_extension_is_replaced', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)

  const created = await store.create(book, { title: 'CON.txt', body: 'safe' })
  assert.equal(created.note.fileName, 'note-CON.txt.md')
  const dirs = await readdir(root)
  const bookDir = dirs.find(name => name.startsWith('三体-abcdef12'))!
  const files = await readdir(join(root, bookDir))
  assert.ok(files.includes('note-CON.txt.md'))
  assert.equal(files.some(name => /^(con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(name)), false)

  const dotted = await store.create(book, { title: '1.2 简介', body: '正文' })
  assert.equal(dotted.note.fileName, '1.2-简介.md')
})

test('external_open_uses_shell_execute_on_windows', () => {
  const file = join('E:', 'Books', 'notes', 'book.md')
  assert.deepEqual(externalOpenCommand(file, 'win32'), {
    command: 'rundll32.exe',
    args: ['url.dll,FileProtocolHandler', file],
  })
  assert.deepEqual(externalOpenCommand(file, 'darwin'), { command: 'open', args: [file] })
  assert.deepEqual(externalOpenCommand(file, 'linux'), { command: 'xdg-open', args: [file] })
})
