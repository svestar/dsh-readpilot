import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNoteFileStore, NoteFileError } from '../src/host/modules/notes/files/index.ts'
import { parseFrontMatter } from '../src/host/modules/notes/files/paths.ts'
import { setFrontMatterField, snapshotContent } from '../src/host/modules/notes/files/snapshots.ts'

async function makeRoot(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-note-hardening-'))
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

async function hiddenBookNoteState(t: any) {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  await setup.create(book, { kind: 'book', title: '整书笔记', body: '版本 1' })
  await setup.write(book, 'book', { body: '版本 2' })
  const history = await setup.listHistory(book, 'book')
  assert.equal(history.length, 1)
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, 'book.md')
  const historyDir = join(bookDir, '.history', 'book')
  const failing = createNoteFileStore(root, {
    removeNoteFile: async () => { throw busy() },
    renameFile: async (from, to) => {
      if (from.includes('.removing-') && to === notePath) throw busy('restore-note')
      await rename(from, to)
    },
  })
  await assert.rejects(
    () => failing.remove(book, 'book'),
    (error: any) => error instanceof NoteFileError && error.code === 'invalid-note',
  )
  const hidden = (await readdir(bookDir)).find(name => name.includes('.removing-'))
  assert.ok(hidden)
  await assert.rejects(() => stat(notePath), (error: any) => error?.code === 'ENOENT')
  return {
    root, bookDir, notePath, historyDir,
    hiddenPath: join(bookDir, hidden!),
    snapshotId: history[0].id,
  }
}

test('note_gc_keeps_dirs', async t => {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  const removed = await setup.create(book, { title: '回滚历史', body: '版本 1' })
  await setup.write(book, removed.note.id, { body: '版本 2' })
  const removedHistory = await setup.listHistory(book, removed.note.id)
  assert.equal(removedHistory.length, 1)
  const staleNote = await setup.create(book, { title: '旧代次', body: '版本 1' })
  await setup.write(book, staleNote.note.id, { body: '版本 2' })
  const staleHistory = await setup.listHistory(book, staleNote.note.id)
  assert.equal(staleHistory.length, 1)
  const activeNote = await setup.create(book, { title: '活跃历史', body: '版本 1' })
  await setup.write(book, activeNote.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const historyRoot = join(bookDir, '.history')
  const removedNotePath = join(bookDir, removed.note.fileName)
  const removedHistoryDir = join(historyRoot, removed.note.id)
  const failing = createNoteFileStore(root, {
    removeNoteFile: async () => { throw busy() },
    renameFile: async (from, to) => {
      if (to === removedHistoryDir) throw busy('restore-history')
      await rename(from, to)
    },
  })
  await assert.rejects(() => failing.remove(book, removed.note.id), (error: any) => error?.code === 'invalid-note')
  assert.ok((await stat(removedNotePath)).isFile())
  const removing = (await readdir(historyRoot)).find(name => name.includes('.removing-'))
  assert.ok(removing)
  const removingPath = join(historyRoot, removing!)
  const staleDir = join(historyRoot, `${staleNote.note.id}.stale-deadbeef`)
  await mkdir(staleDir, { recursive: true })
  const staleSnapshot = await readFile(join(historyRoot, staleNote.note.id, staleHistory[0].id), 'utf8')
  await writeFile(join(staleDir, staleHistory[0].id), staleSnapshot, 'utf8')
  await writeFile(
    join(staleDir, '.doc'),
    docIdOf(await readFile(join(bookDir, staleNote.note.fileName), 'utf8')),
    'utf8',
  )
  await rm(join(historyRoot, staleNote.note.id), { recursive: true, force: true })
  const activeHistoryDir = join(historyRoot, activeNote.note.id)
  const orphanDir = join(historyRoot, 'ghost-note')
  await mkdir(orphanDir, { recursive: true })

  let failCode: string | null = null
  const readText = async (path: string) => {
    if (failCode && (path.includes('.removing-') || path.includes('.stale-'))) {
      if (path.endsWith('.doc') || path.endsWith('.md')) throw Object.assign(new Error('locked'), { code: failCode })
    }
    return readFile(path, 'utf8')
  }
  const store = createNoteFileStore(root, { readText })
  for (const code of ['EACCES', 'EBUSY']) {
    failCode = code
    const listed = await store.list(book)
    assert.ok(listed.some(note => note.id === removed.note.id))
    assert.ok((await stat(removingPath)).isDirectory())
    assert.ok((await readdir(removingPath)).includes(removedHistory[0].id))
    assert.ok((await stat(staleDir)).isDirectory())
    assert.ok((await readdir(staleDir)).includes(staleHistory[0].id))
    assert.ok((await stat(activeHistoryDir)).isDirectory())
  }
  failCode = null
  await store.list(book)
  assert.ok((await stat(removedHistoryDir)).isDirectory())
  assert.deepEqual(
    (await store.listHistory(book, removed.note.id)).map(entry => entry.id),
    [removedHistory[0].id],
  )
  assert.deepEqual(
    (await store.listHistory(book, staleNote.note.id)).map(entry => entry.id),
    [staleHistory[0].id],
  )
  await assert.rejects(() => stat(staleDir), (error: any) => error?.code === 'ENOENT')
  await assert.rejects(() => stat(orphanDir), (error: any) => error?.code === 'ENOENT')
  assert.ok((await store.listHistory(book, activeNote.note.id)).length === 1)
})

test('note_hidden_keeps_history', async t => {
  const state = await hiddenBookNoteState(t)
  const raw = await readFile(state.hiddenPath, 'utf8')
  const broken = raw.replace(/^id: .*\n/m, 'id: ../bad\n')
  assert.notEqual(broken, raw)
  await writeFile(state.hiddenPath, broken, 'utf8')
  const blocked = createNoteFileStore(state.root, {
    renameFile: async (from, to) => {
      if (from.includes('.removing-') && to === state.notePath) throw busy('still-busy')
      await rename(from, to)
    },
  })
  assert.deepEqual(await blocked.list(book), [])
  assert.deepEqual(await blocked.list(book), [])
  assert.ok((await stat(state.historyDir)).isDirectory())
  assert.ok((await readdir(state.historyDir)).includes(state.snapshotId))
  const normal = createNoteFileStore(state.root)
  assert.deepEqual((await normal.list(book)).map(note => note.id), ['book'])
  assert.match((await normal.read(book, 'book')).body, /版本 2/)
  assert.deepEqual(
    (await normal.listHistory(book, 'book')).map(entry => entry.id),
    [state.snapshotId],
  )
  assert.match((await normal.readHistory(book, 'book', state.snapshotId)).body, /版本 1/)
})

test('note_recovery_unique_ids', async t => {
  const first = await hiddenBookNoteState(t)
  const storeA = createNoteFileStore(first.root)
  await assert.rejects(
    () => storeA.create(book, { kind: 'book', title: '整书笔记', body: '新总览' }),
    (error: any) => error?.code === 'note-exists',
  )
  assert.deepEqual((await storeA.list(book)).map(note => note.id), ['book'])
  assert.match((await storeA.read(book, 'book')).body, /版本 2/)
  assert.deepEqual(
    (await storeA.listHistory(book, 'book')).map(entry => entry.id),
    [first.snapshotId],
  )
  await assert.rejects(
    () => storeA.create(book, { kind: 'book', title: '整书笔记', body: '再次' }),
    (error: any) => error?.code === 'note-exists',
  )
  assert.match((await storeA.write(book, 'book', { body: '版本 3' })).body, /版本 3/)
  assert.ok((await storeA.listHistory(book, 'book')).some(entry => entry.id === first.snapshotId))
  assert.equal(await storeA.remove(book, 'book'), true)
  assert.deepEqual(await storeA.list(book), [])
  assert.deepEqual((await readdir(first.bookDir)).filter(name => name.includes('.removing-')), [])

  const second = await hiddenBookNoteState(t)
  const blocked = createNoteFileStore(second.root, {
    renameFile: async (from, to) => {
      if (from.includes('.removing-') && to === second.notePath) throw busy('still-busy')
      await rename(from, to)
    },
  })
  await assert.rejects(
    () => blocked.create(book, { kind: 'book', title: '整书笔记', body: '新总览' }),
    (error: any) => error?.code === 'note-exists',
  )
  await assert.rejects(() => stat(second.notePath), (error: any) => error?.code === 'ENOENT')
  assert.deepEqual(await blocked.list(book), [])
  assert.ok((await stat(second.historyDir)).isDirectory())
  assert.deepEqual((await createNoteFileStore(second.root).list(book)).map(note => note.id), ['book'])

  const third = await hiddenBookNoteState(t)
  const visibleRaw = `---\nid: book\nkind: book\ntitle: "新整书"\nbookId: ${book.id}\ndocId: 1111111111111111\ncreated: 3000\nupdated: 3000\n---\n\n新总览\n`
  await writeFile(third.notePath, visibleRaw, 'utf8')
  const storeC = createNoteFileStore(third.root)
  const listedC = await storeC.list(book)
  assert.equal(listedC.length, 2)
  assert.equal(new Set(listedC.map(note => note.id)).size, 2)
  const visible = listedC.find(note => note.id === 'book')
  const moved = listedC.find(note => note.id !== 'book')
  assert.ok(visible && moved)
  assert.match((await storeC.read(book, 'book')).body, /新总览/)
  assert.match((await storeC.read(book, moved!.id)).body, /版本 2/)
  assert.deepEqual((await readdir(third.bookDir)).filter(name => name.includes('.removing-')), [])
  assert.deepEqual(
    (await storeC.listHistory(book, moved!.id)).map(entry => entry.id),
    [third.snapshotId],
  )
  assert.match((await storeC.readHistory(book, moved!.id, third.snapshotId)).body, /版本 1/)
  assert.match((await storeC.write(book, moved!.id, { body: '版本 3' })).body, /版本 3/)
  assert.equal(await storeC.remove(book, moved!.id), true)
  assert.deepEqual((await storeC.list(book)).map(note => note.id), ['book'])
})

test('note_legacy_snapshot_kept', async t => {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  const created = await setup.create(book, { title: '旧快照', body: '版本 1' })
  await setup.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const historyDir = join(bookDir, '.history', created.note.id)
  const history = await setup.listHistory(book, created.note.id)
  assert.equal(history.length, 1)
  const legacyId = history[0].id
  const legacyPath = join(historyDir, legacyId)
  const noteRaw = await readFile(notePath, 'utf8')
  const docId = docIdOf(noteRaw)
  const snapshotRaw = await readFile(legacyPath, 'utf8')
  assert.match(snapshotRaw, /^docId: /m)
  await writeFile(legacyPath, snapshotRaw.replace(/^docId: .*\n/m, ''), 'utf8')
  const strippedNote = noteRaw.replace(/^docId: .*\n/m, '')
  await writeFile(notePath, strippedNote, 'utf8')

  const store = createNoteFileStore(root, { maxHistory: 2 })
  assert.match((await store.read(book, created.note.id)).body, /版本 2/)
  assert.ok((await stat(historyDir)).isDirectory())
  assert.ok((await readdir(historyDir)).includes(legacyId))
  await writeFile(notePath, noteRaw, 'utf8')
  assert.deepEqual(await store.listHistory(book, created.note.id), [])
  assert.equal(await store.removeHistory(book, created.note.id, legacyId), false)

  await store.write(book, created.note.id, { body: '版本 3' })
  await store.write(book, created.note.id, { body: '版本 4' })
  await store.write(book, created.note.id, { body: '版本 5' })
  assert.equal((await store.listHistory(book, created.note.id)).length, 2)
  assert.ok((await stat(legacyPath)).isFile())
  assert.doesNotMatch(await readFile(legacyPath, 'utf8'), /^docId: /m)
  assert.equal(await store.clearHistory(book, created.note.id), 2)
  assert.ok((await stat(legacyPath)).isFile())

  const fixed = (await readFile(legacyPath, 'utf8')).replace(/^---\n/, `---\ndocId: ${docId}\n`)
  await writeFile(legacyPath, fixed, 'utf8')
  assert.deepEqual((await store.listHistory(book, created.note.id)).map(entry => entry.id), [legacyId])
  assert.match((await store.readHistory(book, created.note.id, legacyId)).body, /版本 1/)
})

test('note_snapshot_fields', async t => {
  const root = await makeRoot(t)
  const store = createNoteFileStore(root)
  const created = await store.create(book, { title: '格式保留', body: '版本 1' })
  await store.write(book, created.note.id, { body: '版本 2' })
  const bookDir = await bookDirOf(root)
  const notePath = join(bookDir, created.note.fileName)
  const docId = docIdOf(await readFile(notePath, 'utf8'))
  const custom = [
    '---',
    '# 用户注释',
    `id: ${created.note.id}`,
    'kind: topic',
    "title: '保留标题'",
    'custom: "自定义字段"',
    `bookId: ${book.id}`,
    `created: ${created.note.createdAt}`,
    `updated: ${created.note.updatedAt}`,
    'tags: [a, b]',
    '---',
    '',
    '版本 2 外部',
    '',
  ].join('\n')
  await writeFile(notePath, custom, 'utf8')
  assert.match((await store.write(book, created.note.id, { body: '版本 3' })).body, /版本 3/)
  const afterMissing = await store.listHistory(book, created.note.id)
  let kept: string | undefined
  for (const entry of afterMissing) {
    const content = (await store.readHistory(book, created.note.id, entry.id)).content
    if (content.includes('custom: "自定义字段"')) kept = entry.id
  }
  assert.ok(kept)
  const snapshot = await store.readHistory(book, created.note.id, kept!)
  assert.match(snapshot.content, /^# 用户注释$/m)
  assert.match(snapshot.content, /^custom: "自定义字段"$/m)
  assert.match(snapshot.content, /^tags: \[a, b\]$/m)
  assert.match(snapshot.content, /^title: '保留标题'$/m)
  assert.match(snapshot.content, new RegExp(`^docId: ${docId}$`, 'm'))
  assert.match(snapshot.body, /版本 2 外部/)
  assert.match((await store.restoreHistory(book, created.note.id, kept!)).body, /版本 2 外部/)
  const restoredRaw = await readFile(notePath, 'utf8')
  assert.match(restoredRaw, /^# 用户注释$/m)
  assert.match(restoredRaw, /^custom: "自定义字段"$/m)
  assert.match(restoredRaw, /^title: '保留标题'$/m)

  const wrong = restoredRaw.replace(/^docId: .*$/m, 'docId: not-valid').replace('title:', 'extra: keep\ntitle:')
  await writeFile(notePath, wrong, 'utf8')
  await store.write(book, created.note.id, { body: '版本 4' })
  let replaced: string | undefined
  for (const entry of await store.listHistory(book, created.note.id)) {
    const content = (await store.readHistory(book, created.note.id, entry.id)).content
    if (content.includes('extra: keep')) replaced = content
  }
  assert.ok(replaced)
  assert.match(replaced!, new RegExp(`^docId: ${docId}$`, 'm'))
  assert.doesNotMatch(replaced!, /docId: not-valid/)
  assert.match(replaced!, /^extra: keep$/m)
  assert.match(replaced!, /^custom: "自定义字段"$/m)

  const synthesized = snapshotContent(created.note, docId, '无 front-matter 正文\n')
  assert.match(synthesized, /^---\n/)
  assert.match(synthesized, new RegExp(`^docId: ${docId}$`, 'm'))
  assert.match(synthesized, /无 front-matter 正文/)
})

test('note_fm_nested', () => {
  const raw = [
    '---',
    'id: old-id',
    'title: "原"',
    'meta:',
    '  id: nested-id',
    '  docId: nested-doc',
    'note: |',
    '  docId: block-doc',
    '---',
    '',
    '正文',
  ].join('\n')
  const updated = setFrontMatterField(raw, 'docId', 'aaaaaaaaaaaaaaaa')
  assert.ok(updated)
  assert.match(updated!, /^docId: aaaaaaaaaaaaaaaa$/m)
  assert.match(updated!, /^  docId: nested-doc$/m)
  assert.match(updated!, /^  docId: block-doc$/m)
  assert.equal(parseFrontMatter(updated!).meta.docId, 'aaaaaaaaaaaaaaaa')
  const withoutTop = raw.replace(/^id: old-id\n/m, '')
  const added = setFrontMatterField(withoutTop, 'id', 'new-id')
  assert.ok(added)
  assert.match(added!, /^id: new-id$/m)
  assert.match(added!, /^  id: nested-id$/m)
  assert.equal(parseFrontMatter(added!).meta.id, 'new-id')
  const replaced = setFrontMatterField(raw, 'id', 'new-id')
  assert.ok(replaced)
  assert.match(replaced!, /^id: new-id$/m)
  assert.match(replaced!, /^  id: nested-id$/m)
  assert.equal(parseFrontMatter(replaced!).meta.id, 'new-id')
})
test('note_fm_trailing', () => {
  const raw = [
    '---',
    '# 注释',
    'id: old-id',
    'kind: topic',
    "title: '保留'",
    `bookId: ${book.id}`,
    'meta:',
    '  docId: nested-doc',
    'custom: "保留字段"',
    '--- ',
    '',
    '正文保留',
    '',
  ].join('\n')
  const updated = setFrontMatterField(raw, 'docId', 'bbbbbbbbbbbbbbbb')
  assert.ok(updated)
  assert.match(updated!, /^custom: "保留字段"$/m)
  assert.match(updated!, /^# 注释$/m)
  assert.match(updated!, /^  docId: nested-doc$/m)
  assert.match(updated!, /^docId: bbbbbbbbbbbbbbbb$/m)
  assert.match(updated!, /^--- $/m)
  assert.equal(parseFrontMatter(updated!).meta.docId, 'bbbbbbbbbbbbbbbb')
  assert.equal(parseFrontMatter(raw).body, '正文保留\n')
  assert.equal(parseFrontMatter(updated!).body, parseFrontMatter(raw).body)
  const note = { id: 'note-1', kind: 'topic', title: '保留', bookId: book.id, fileName: '保留.md', path: 'notes/x/保留.md', size: 0, hash: 'hash', createdAt: 1, updatedAt: 2 }
  const content = snapshotContent(note as any, 'bbbbbbbbbbbbbbbb', raw)
  assert.match(content, /^custom: "保留字段"$/m)
  assert.match(content, /^title: '保留'$/m)
  assert.match(content, /^--- $/m)
  assert.match(content, /^docId: bbbbbbbbbbbbbbbb$/m)
})
