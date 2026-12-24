import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createReaderApi } from '../src/host/app.ts'
import { NOTES_MARKER } from '../src/host/lib/notes-paths.ts'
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
