import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/host/app.ts'
import { BACKUP_ENDPOINTS } from '../src/shared/contracts/backup.ts'
import { fakeContext } from './support/api-helpers.ts'

test('backup_restore_through_router_refreshes_prompt_contexts', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-backup-router-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const sourceLibrary = join(root, 'source-books')
  const sourceData = join(root, 'source-data')
  const targetLibrary = join(root, 'target-books')
  const targetData = join(root, 'target-data')
  await Promise.all([mkdir(sourceLibrary, { recursive: true }), mkdir(targetLibrary, { recursive: true })])
  const bookFile = join(sourceLibrary, 'demo.txt')
  await writeFile(bookFile, '第一章 开始\n\n迁移测试内容。', 'utf8')
  await copyFile(bookFile, join(targetLibrary, 'demo.txt'))

  const source = createApp({ ctx: fakeContext() as any, dataDir: sourceData })
  t.after(() => source.dispose())
  const sourceBookId = (await source.api.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.api.memory({ action: 'setMode', mode: 'on' })
  await source.api.memory({ action: 'write', bookId: sourceBookId, scope: 'book', text: 'RESTORED_MEMORY' })
  await source.api.setNotesGlobal({ enabled: true })
  await source.api.setNoteContext({ bookId: sourceBookId, enabled: true })
  await source.api.handleRpc('notes', {
    action: 'add',
    bookId: sourceBookId,
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '迁移测试内容',
    note: 'RESTORED_NOTE',
  })
  await source.api.role({ action: 'write', bookId: sourceBookId, scope: 'global', text: 'RESTORED_ROLE' })
  const backup = await source.api.backupExport()

  const target = createApp({ ctx: fakeContext() as any, dataDir: targetData })
  t.after(() => target.dispose())
  const targetBookId = (await target.api.configureLibrary({ path: targetLibrary })).books[0].id
  await target.api.setCompanionSession({ bookId: targetBookId, sessionId: 's1' })
  await target.api.memory({ action: 'setMode', mode: 'on' })
  await target.api.memory({ action: 'write', bookId: targetBookId, scope: 'book', text: 'STALE_MEMORY' })
  await target.api.setNotesGlobal({ enabled: true })
  await target.api.setNoteContext({ bookId: targetBookId, enabled: true })
  await target.api.handleRpc('notes', {
    action: 'add',
    bookId: targetBookId,
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '迁移测试内容',
    note: 'STALE_NOTE',
  })
  await target.api.role({ action: 'write', bookId: targetBookId, scope: 'global', text: 'STALE_ROLE' })
  target.api.recordReaderReceipt({ type: 'annotation.add', bookId: targetBookId, summary: 'STALE_ONLY_ACTION' })

  assert.match(target.api.roleContextOf('s1'), /STALE_ROLE/)
  assert.match(target.api.memoryContextFor('s1'), /STALE_MEMORY/)
  assert.match(target.api.notesContextFor('s1'), /STALE_NOTE/)
  assert.doesNotMatch(target.api.companionContextOf('s1'), /STALE_ONLY_ACTION/)

  await target.router.handle(BACKUP_ENDPOINTS.backupRestore, { archivePath: backup.path, libraryPath: targetLibrary })

  assert.match(target.api.roleContextOf('s1'), /RESTORED_ROLE/)
  assert.doesNotMatch(target.api.roleContextOf('s1'), /STALE_ROLE/)
  assert.match(target.api.memoryContextFor('s1'), /RESTORED_MEMORY/)
  assert.match(target.api.notesContextFor('s1'), /RESTORED_NOTE/)
  assert.match(target.api.companionContextOf('s1'), /STALE_ONLY_ACTION/)
})
