import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createReaderApi } from '../src/host/app.ts'
import { NOTES_MARKER } from '../src/host/lib/notes-paths.ts'
import { enqueueWrite } from '../src/host/lib/write-queue.ts'
import { restoreBackup } from '../src/host/modules/backup/index.ts'
import { scanLibrary } from '../src/host/modules/library/book.ts'
import { fakeContext } from './support/api-helpers.ts'

test('backup_restore_does_not_follow_linked_notes_root', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-backup-link-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const sourceLibrary = join(root, 'source-books')
  const sourceData = join(root, 'source-data')
  const targetLibrary = join(root, 'target-books')
  const targetData = join(root, 'target-data')
  await mkdir(sourceLibrary, { recursive: true })
  await mkdir(targetLibrary, { recursive: true })
  const content = '# 第一章\n\n同内容的书。\n'
  await writeFile(join(sourceLibrary, 'source.txt'), content, 'utf8')
  await writeFile(join(targetLibrary, 'target.txt'), content, 'utf8')

  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.handleRpc('noteFiles', {
    action: 'create',
    bookId: sourceBookId,
    kind: 'book',
    title: '备份里的长笔记',
    body: '不能写到目标库外',
  })
  const backup = await source.backupExport()

  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const targetBookId = (await target.configureLibrary({ path: targetLibrary })).books[0].id
  const notesLink = join(targetLibrary, 'notes')
  const outside = join(root, 'outside')
  await mkdir(outside, { recursive: true })
  await symlink(outside, notesLink, 'junction')
  await writeFile(join(outside, NOTES_MARKER), 'dsh-readpilot notes\n', 'utf8')
  const victim = join(outside, 'victim-dir')
  await mkdir(victim)
  await writeFile(join(victim, '.book.json'), JSON.stringify({ bookId: targetBookId }), 'utf8')
  const privateFile = join(victim, 'private.md')
  const secret = '书库外的私有内容'
  await writeFile(privateFile, secret, 'utf8')
  const outsideBefore = (await readdir(outside, { recursive: true })).sort()

  const exported = await target.backupExport()
  const zip = await JSZip.loadAsync(await readFile(exported.path))
  assert.equal(Object.keys(zip.files).some(name => name.endsWith('/private.md')), false, '导出不读取链接外内容')
  const listed = await target.handleRpc('noteFiles', { action: 'list', bookId: targetBookId })
  assert.equal(listed.ok, false)
  assert.equal(listed.error?.code, 'notes-dir-conflict')

  const restored = await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  assert.equal(restored.matched, 1)
  assert.equal(restored.longNotes, 0, '链接的 notes 目录不能被接管')
  assert.equal(await readFile(privateFile, 'utf8'), secret)
  assert.deepEqual((await readdir(outside, { recursive: true })).sort(), outsideBefore)
})

test('backup_restore_rechecks_notes_root_after_queue_wait', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-backup-link-race-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const sourceLibrary = join(root, 'source-books')
  const sourceData = join(root, 'source-data')
  const targetLibrary = join(root, 'target-books')
  const targetData = join(root, 'target-data')
  await mkdir(sourceLibrary, { recursive: true })
  await mkdir(targetLibrary, { recursive: true })
  const content = '# 第一章\n\n同内容的书。\n'
  await writeFile(join(sourceLibrary, 'source.txt'), content, 'utf8')
  await writeFile(join(targetLibrary, 'target.txt'), content, 'utf8')
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.handleRpc('noteFiles', {
    action: 'create', bookId: sourceBookId, kind: 'book', title: '迟到的长笔记', body: '不能删除外部内容',
  })
  const backup = await source.backupExport()

  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  await target.configureLibrary({ path: targetLibrary })
  const targetBooks = await scanLibrary(targetLibrary)
  const targetBookId = targetBooks[0].id
  const notesRoot = join(targetLibrary, 'notes')
  await mkdir(notesRoot, { recursive: true })
  await writeFile(join(notesRoot, NOTES_MARKER), 'dsh-readpilot notes\n', 'utf8')
  const outside = join(root, 'outside')
  await mkdir(outside, { recursive: true })
  await writeFile(join(outside, NOTES_MARKER), 'dsh-readpilot notes\n', 'utf8')
  const victim = join(outside, 'victim-dir')
  await mkdir(victim)
  await writeFile(join(victim, '.book.json'), JSON.stringify({ bookId: targetBookId }), 'utf8')
  const privateFile = join(victim, 'private.md')
  await writeFile(privateFile, '书库外的私有内容', 'utf8')
  const outsideBefore = (await readdir(outside, { recursive: true })).sort()

  const key = `${notesRoot}::${targetBookId}`
  let started!: () => void
  const holding = new Promise<void>(resolve => { started = resolve })
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  const blocker = enqueueWrite(key, async () => {
    started()
    await held
  })
  await holding
  let queued!: () => void
  const waiting = new Promise<void>(resolve => { queued = resolve })
  const restoring = restoreBackup(backup.path, targetData, targetLibrary, targetBooks, 'test', undefined, {
    afterNotesEnqueue: hookKey => { if (hookKey === key) queued() },
  })
  await waiting

  await rename(notesRoot, join(targetLibrary, 'notes-safe'))
  await symlink(outside, notesRoot, 'junction')
  release()
  await blocker
  const error = await restoring.then(() => null, cause => cause)
  assert.equal(error?.code, 'notes-dir-conflict')
  assert.equal(await readFile(privateFile, 'utf8'), '书库外的私有内容')
  assert.deepEqual((await readdir(outside, { recursive: true })).sort(), outsideBefore)
})
