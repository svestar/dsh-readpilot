import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNoteFileStore, NoteFileError } from '../src/host/modules/notes/files/index.ts'

async function makeRoot(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-note-migration-'))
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

async function hiddenConflictState(t: any, snapshots = 2) {
  const root = await makeRoot(t)
  const setup = createNoteFileStore(root)
  await setup.create(book, { kind: 'book', title: '整书笔记', body: '版本 1' })
  for (let version = 2; version <= snapshots + 1; version += 1) {
    await setup.write(book, 'book', { body: `版本 ${version}` })
  }
  const history = await setup.listHistory(book, 'book')
  assert.equal(history.length, snapshots)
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
  const hiddenName = (await readdir(bookDir)).find(name => name.includes('.removing-'))
  assert.ok(hiddenName)
  const hiddenPath = join(bookDir, hiddenName!)
  const visibleRaw = `---\nid: book\nkind: book\ntitle: "新整书"\nbookId: ${book.id}\ndocId: 1111111111111111\ncreated: 3000\nupdated: 3000\n---\n\n新总览\n`
  await writeFile(notePath, visibleRaw, 'utf8')
  return { root, bookDir, notePath, historyDir, hiddenPath, history }
}

async function assertHistoryIntact(state: any) {
  for (const entry of state.history) {
    assert.match(await readFile(join(state.historyDir, entry.id), 'utf8'), /^id: book$/m)
  }
}

async function assertRecoveredWithHistory(root: string, state: any, expectedId?: string) {
  const store = createNoteFileStore(root)
  const notes = await store.list(book)
  assert.equal(notes.length, 2)
  assert.equal(new Set(notes.map(note => note.id)).size, 2)
  const moved = notes.find(note => note.id !== 'book')!
  assert.ok(moved)
  if (expectedId) assert.equal(moved.id, expectedId)
  assert.match((await store.read(book, moved.id)).body, /版本 3/)
  assert.deepEqual((await store.listHistory(book, moved.id)).length, 2)
  const bodies: string[] = []
  for (const entry of await store.listHistory(book, moved.id)) {
    bodies.push((await store.readHistory(book, moved.id, entry.id)).body)
  }
  assert.ok(bodies.some(body => /版本 1/.test(body)))
  assert.ok(bodies.some(body => /版本 2/.test(body)))
}

test('note_mig_snapshot', async t => {
  for (const mode of ['partial', 'all'] as const) {
    const state = await hiddenConflictState(t, 2)
    const snapshotIds = state.history.map(entry => entry.id)
    const failing = createNoteFileStore(state.root, {
      renameFile: async (from, to) => {
        const stagingSnapshot = to.includes('.staging-') && snapshotIds.some(id => to.endsWith(id))
        if (stagingSnapshot && (mode === 'all' || to.endsWith(snapshotIds[1]))) throw busy('disk-full')
        await rename(from, to)
      },
    })
    assert.deepEqual((await failing.list(book)).map(note => note.id), ['book'])
    assert.ok((await stat(state.hiddenPath)).isFile())
    assert.deepEqual((await readdir(join(state.bookDir, '.history'))).sort(), ['book'])
    await assertHistoryIntact(state)
    await assertRecoveredWithHistory(state.root, state)
  }
})

test('note_mig_dir', async t => {
  const state = await hiddenConflictState(t, 2)
  const failing = createNoteFileStore(state.root, {
    renameFile: async (from, to) => {
      if (/\.staging-[0-9a-f]+$/.test(from) && to.startsWith(join(state.bookDir, '.history'))) throw busy('rename-dir')
      await rename(from, to)
    },
  })
  assert.deepEqual((await failing.list(book)).map(note => note.id), ['book'])
  assert.ok((await stat(state.hiddenPath)).isFile())
  assert.match(await readFile(state.hiddenPath, 'utf8'), /^id: book$/m)
  assert.deepEqual((await readdir(join(state.bookDir, '.history'))).sort(), ['book'])
  await assertHistoryIntact(state)
  await assertRecoveredWithHistory(state.root, state)
})

test('note_mig_publish', async t => {
  const state = await hiddenConflictState(t, 2)
  const failing = createNoteFileStore(state.root, {
    renameFile: async (from, to) => {
      if (from === state.hiddenPath && !to.includes('.removing-')) throw busy('publish')
      await rename(from, to)
    },
  })
  assert.deepEqual((await failing.list(book)).map(note => note.id), ['book'])
  assert.match(await readFile(state.hiddenPath, 'utf8'), /^id: book$/m)
  assert.deepEqual((await readdir(join(state.bookDir, '.history'))).sort(), ['book'])
  await assertHistoryIntact(state)
  await assertRecoveredWithHistory(state.root, state)
})

test('note_mig_restore', async t => {
  const state = await hiddenConflictState(t, 2)
  let sourceWrites = 0
  const failing = createNoteFileStore(state.root, {
    renameFile: async (from, to) => {
      if (from === state.hiddenPath && !to.includes('.removing-')) throw busy('publish')
      if (to === state.hiddenPath && (sourceWrites += 1) >= 2) throw busy('restore-note')
      await rename(from, to)
    },
  })
  assert.deepEqual((await failing.list(book)).map(note => note.id), ['book'])
  const intermediate = await readFile(state.hiddenPath, 'utf8')
  const intermediateId = /^id: (recovered-[0-9a-f]+)$/m.exec(intermediate)?.[1]
  assert.ok(intermediateId)
  assert.ok((await stat(join(state.bookDir, '.history', intermediateId!))).isDirectory())
  assert.ok((await stat(state.historyDir)).isDirectory())
  await assertRecoveredWithHistory(state.root, state, intermediateId)
})

test('note_mig_stale', async t => {
  const state = await hiddenConflictState(t, 2)
  const staleDir = join(state.bookDir, '.history', 'book.stale-deadbeef')
  await rename(state.historyDir, staleDir)
  await writeFile(join(staleDir, '.committed'), 'committed\n', 'utf8')
  await mkdir(state.historyDir, { recursive: true })
  await writeFile(join(state.historyDir, '.doc'), '1111111111111111', 'utf8')
  const visibleSnapshot = '1700000000100-aaaaaa.md'
  await writeFile(
    join(state.historyDir, visibleSnapshot),
    `---\nid: book\nkind: book\ntitle: "新整书"\nbookId: ${book.id}\ndocId: 1111111111111111\ncreated: 3000\nupdated: 3000\n---\n\n新快照\n`,
    'utf8',
  )
  const store = createNoteFileStore(state.root)
  const notes = await store.list(book)
  assert.equal(new Set(notes.map(note => note.id)).size, 2)
  const moved = notes.find(note => note.id !== 'book')!
  assert.match(moved.id, /^recovered-[0-9a-f]+$/)
  const history = await store.listHistory(book, moved.id)
  assert.equal(history.length, 2)
  const bodies: string[] = []
  for (const entry of history) bodies.push((await store.readHistory(book, moved.id, entry.id)).body)
  assert.ok(bodies.some(body => /版本 1/.test(body)))
  assert.ok(bodies.some(body => /版本 2/.test(body)))
  await assert.rejects(() => stat(staleDir), (error: any) => error?.code === 'ENOENT')
  assert.deepEqual((await store.listHistory(book, 'book')).map(entry => entry.id), [visibleSnapshot])
  assert.match((await store.readHistory(book, 'book', visibleSnapshot)).body, /新快照/)
})

test('note_mig_multi', async t => {
  const state = await hiddenConflictState(t, 1)
  const staleDir = join(state.bookDir, '.history', 'book.stale-deadbeef')
  await rename(state.historyDir, staleDir)
  const otherStale = join(state.bookDir, '.history', 'book.stale-cafebabe')
  await mkdir(otherStale, { recursive: true })
  const otherSnapshot = '1700000000000-abcdef.md'
  await writeFile(
    join(otherStale, otherSnapshot),
    `---\nid: book\nkind: book\ntitle: "旧"\nbookId: ${book.id}\ncreated: 1\nupdated: 1\n---\n\n别的快照\n`,
    'utf8',
  )
  const store = createNoteFileStore(state.root)
  for (let index = 0; index < 2; index += 1) {
    assert.deepEqual((await store.list(book)).map(note => note.id), ['book'])
    assert.ok((await stat(staleDir)).isDirectory())
    assert.ok((await stat(otherStale)).isDirectory())
    assert.ok((await readdir(staleDir)).includes(state.history[0].id))
    assert.ok((await readdir(otherStale)).includes(otherSnapshot))
    assert.ok((await stat(state.hiddenPath)).isFile())
  }
  assert.match(await readFile(join(staleDir, state.history[0].id), 'utf8'), /^id: book$/m)
})

test('note_mig_unknown', async t => {
  const state = await hiddenConflictState(t, 1)
  const staleDir = join(state.bookDir, '.history', 'book.stale-deadbeef')
  await rename(state.historyDir, staleDir)
  await writeFile(join(staleDir, '.doc'), 'not-a-doc-id', 'utf8')
  const store = createNoteFileStore(state.root)
  assert.deepEqual((await store.list(book)).map(note => note.id), ['book'])
  assert.ok((await stat(staleDir)).isDirectory())
  assert.ok((await readdir(staleDir)).includes(state.history[0].id))
  assert.ok((await stat(state.hiddenPath)).isFile())
})

test('note_mig_doc', async t => {
  const state = await hiddenConflictState(t, 2)
  const visible = await readFile(state.notePath, 'utf8')
  await writeFile(state.notePath, visible.replace(/^docId: .*\n/m, ''), 'utf8')
  const snapshotIds = state.history.map(entry => entry.id)
  const failing = createNoteFileStore(state.root, {
    renameFile: async (from, to) => {
      if (to.includes('.staging-') && snapshotIds.some(id => to.endsWith(id))) throw busy('disk-full')
      await rename(from, to)
    },
  })
  assert.deepEqual((await failing.list(book)).map(note => note.id), ['book'])
  assert.ok((await stat(state.historyDir)).isDirectory())
  await assertHistoryIntact(state)
  await assertRecoveredWithHistory(state.root, state)
})

test('note_mig_atomic', async t => {
  const state = await hiddenConflictState(t, 2)
  const before = await readFile(state.hiddenPath, 'utf8')
  let fail = true
  const store = createNoteFileStore(state.root, {
    renameFile: async (from, to) => {
      if (fail && to === state.hiddenPath) throw busy('disk-full')
      await rename(from, to)
    },
  })
  assert.deepEqual((await store.list(book)).map(note => note.id), ['book'])
  assert.equal(await readFile(state.hiddenPath, 'utf8'), before)
  assert.deepEqual(
    (await readdir(state.bookDir)).filter(name => name.includes('.tmp') && !name.includes('.removing-')),
    [],
  )
  assert.deepEqual((await readdir(join(state.bookDir, '.history'))).sort(), ['book'])
  await assertHistoryIntact(state)
  fail = false
  const notes = await store.list(book)
  assert.equal(new Set(notes.map(note => note.id)).size, 2)
  const moved = notes.find(note => note.id !== 'book')!
  assert.equal((await store.listHistory(book, moved.id)).length, 2)
})

test('note_history_does_not_follow_linked_history_root', async t => {
  const root = await makeRoot(t)
  const notesRoot = join(root, 'notes')
  const store = createNoteFileStore(notesRoot)
  const created = await store.create(book, { title: '人物', body: '第一版' })
  const updated = await store.write(book, created.note.id, { body: '第二版', baseHash: created.hash })
  assert.ok(updated.hash)
  const bookDirName = (await readdir(notesRoot)).find(name => !name.startsWith('.') && name.endsWith(book.id.slice(0, 8)))
  assert.ok(bookDirName)
  const historyRoot = join(notesRoot, bookDirName!, '.history')
  const outside = join(root, 'outside-history')
  await rename(historyRoot, outside)
  await symlink(outside, historyRoot, 'junction')
  const outsideBefore = (await readdir(outside, { recursive: true })).sort()

  const writeError = await store.write(book, created.note.id, {
    body: '第三版', baseHash: updated.hash,
  }).then(() => null, error => error)
  assert.equal(writeError?.code, 'notes-dir-conflict')
  await assert.rejects(() => store.listHistory(book, created.note.id), (error: any) => error?.code === 'notes-dir-conflict')
  await assert.rejects(() => store.remove(book, created.note.id), (error: any) => error?.code === 'notes-dir-conflict')
  assert.deepEqual((await readdir(outside, { recursive: true })).sort(), outsideBefore)
})

test('note_history_does_not_follow_linked_note_history_dir', async t => {
  const root = await makeRoot(t)
  const notesRoot = join(root, 'notes')
  const store = createNoteFileStore(notesRoot)
  const created = await store.create(book, { title: '人物', body: '第一版' })
  const updated = await store.write(book, created.note.id, { body: '第二版', baseHash: created.hash })
  const bookDir = await bookDirOf(notesRoot)
  const historyDir = join(bookDir, '.history', created.note.id)
  const outside = join(root, 'outside-note-history')
  await rename(historyDir, outside)
  await symlink(outside, historyDir, 'junction')
  const outsideBefore = (await readdir(outside, { recursive: true })).sort()

  const writeError = await store.write(book, created.note.id, {
    body: '第三版', baseHash: updated.hash,
  }).then(() => null, error => error)
  assert.equal(writeError?.code, 'notes-dir-conflict')
  await assert.rejects(() => store.listHistory(book, created.note.id), (error: any) => error?.code === 'notes-dir-conflict')
  await assert.rejects(() => store.remove(book, created.note.id), (error: any) => error?.code === 'notes-dir-conflict')
  assert.deepEqual((await readdir(outside, { recursive: true })).sort(), outsideBefore)
})
