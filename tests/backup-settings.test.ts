import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createReaderApi } from '../src/host/app.ts'
import { enqueueWrite } from '../src/host/lib/write-queue.ts'
import { restoreBackup } from '../src/host/modules/backup/index.ts'
import {
  companionSettingsPath,
  loadCompanionSettings,
  saveCompanionSettings,
  updateCompanionSettings,
} from '../src/host/modules/companion/settings-store.ts'
import { scanLibrary } from '../src/host/modules/library/book.ts'
import { loadLibraryIndex, reconcileBooks } from '../src/host/modules/library/index-store.ts'
import { fakeContext } from './support/api-helpers.ts'

async function makeRoot(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-backup-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const [sourceLibrary, sourceData, targetLibrary, targetData] = ['source-books', 'source-data', 'target-books', 'target-data'].map(name => join(root, name))
  await Promise.all([mkdir(sourceLibrary, { recursive: true }), mkdir(targetLibrary, { recursive: true })])
  await writeFile(join(sourceLibrary, 'demo.txt'), '第一章 开始\n\n迁移测试内容。', 'utf8')
  return { sourceLibrary, sourceData, targetLibrary, targetData }
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

async function rewriteCompanion(archivePath: string, companion: unknown): Promise<void> {
  const zip = await JSZip.loadAsync(await readFile(archivePath))
  zip.file('data/companion.json', `${JSON.stringify(companion)}\n`)
  await writeFile(archivePath, await zip.generateAsync({ type: 'nodebuffer' }))
}

async function copyBooks(sourceLibrary: string, targetLibrary: string, names: string[]): Promise<void> {
  for (const name of names) {
    await copyFile(join(sourceLibrary, name), join(targetLibrary, name))
  }
}

test('backup_restore_serializes_settings_writes_behind_queue', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.setBookTags({ bookId: sourceBookId, tags: ['迁移'] })
  await source.setNotesGlobal({ enabled: true })
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const targetBookId = (await target.configureLibrary({ path: targetLibrary })).books[0].id
  const targetBooks = reconcileBooks(await scanLibrary(targetLibrary), await loadLibraryIndex(targetData))

  let releaseMeta!: () => void
  const metaGate = new Promise<void>(resolve => { releaseMeta = resolve })
  let releaseCompanion!: () => void
  const companionGate = new Promise<void>(resolve => { releaseCompanion = resolve })
  const metaStarted = deferred()
  const companionStarted = deferred()
  const metaFile = join(targetData, 'library-meta.json')
  const heldMeta = enqueueWrite(metaFile, async () => {
    metaStarted.resolve()
    await metaGate
    const meta = await readFile(metaFile, 'utf8').then(JSON.parse, () => ({}))
    await writeFile(metaFile, JSON.stringify({ ...meta, tags: { ...(meta.tags ?? {}), [targetBookId]: ['旧标签'] } }))
  })
  const heldCompanion = enqueueWrite(companionSettingsPath(targetData), async () => {
    companionStarted.resolve()
    await companionGate
    await saveCompanionSettings(targetData, { ...(await loadCompanionSettings(targetData)), notesGlobal: false })
  })
  await Promise.all([metaStarted.promise, companionStarted.promise])

  const metaQueued = deferred()
  const settingsQueued = deferred()
  const settingsUpdater = async (mutate: Parameters<typeof updateCompanionSettings>[1]) => {
    const pending = updateCompanionSettings(targetData, mutate)
    settingsQueued.resolve()
    return pending
  }
  const restoring = restoreBackup(backup.path, targetData, targetLibrary, targetBooks, 'test', settingsUpdater, {
    afterMetaEnqueue: () => metaQueued.resolve(),
  })
  await metaQueued.promise
  assert.equal((await loadCompanionSettings(targetData)).notesGlobal, false, '恢复应等待元信息写入完成')
  releaseMeta()
  await settingsQueued.promise
  assert.equal((await loadCompanionSettings(targetData)).notesGlobal, false, '恢复应等待伴读设置写入完成')
  releaseCompanion()
  const [restored] = await Promise.all([restoring, heldMeta, heldCompanion])
  assert.equal(restored.matched, 1)
  assert.equal((await loadCompanionSettings(targetData)).notesGlobal, true)
  assert.deepEqual((await target.state()).tags[targetBookId], ['迁移'])
})

test('backup_restore_migrates_legacy_companion_settings', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  await writeFile(join(sourceLibrary, 'extra.txt'), '第二章 额外\n\n另一本书。', 'utf8')
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceState = await source.configureLibrary({ path: sourceLibrary })
  const sourceDemoId = sourceState.books.find(book => book.title === 'demo')!.id
  const sourceExtraId = sourceState.books.find(book => book.title === 'extra')!.id
  const backup = await source.backupExport()
  await rewriteCompanion(backup.path, {
    notes: { [sourceDemoId]: true, [sourceExtraId]: false },
    notesGlobal: true,
    memory: {
      mode: 'ask',
      books: { [sourceDemoId]: 'on' },
      bookReaders: { [sourceDemoId]: 'off' },
    },
    roles: {
      enabled: false,
      books: { [sourceDemoId]: true, [sourceExtraId]: false },
      playPrompt: false,
      playPrompts: { [sourceDemoId]: true },
    },
    autoApplyNotes: true,
  })
  await copyBooks(sourceLibrary, targetLibrary, ['demo.txt', 'extra.txt'])
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const targetState = await target.configureLibrary({ path: targetLibrary })
  const targetDemoId = targetState.books.find(book => book.title === 'demo')!.id
  const targetExtraId = targetState.books.find(book => book.title === 'extra')!.id
  await target.memory({ action: 'setMode', mode: 'on' })
  await target.role({ action: 'setBookSource', bookId: targetExtraId, source: 'default' })

  const restored = await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  assert.equal(restored.matched, 2)
  const settings = await loadCompanionSettings(targetData)
  assert.equal(settings.memory.mode, 'off', '旧版 ask 迁移为 off')
  assert.equal(settings.roles.books[targetDemoId], 'book', '旧版 true 迁移为 book')
  assert.equal(settings.roles.books[targetExtraId], undefined, '旧版 false 等价于跟随全局')
  assert.equal((await target.role({ action: 'status', bookId: targetExtraId })).bookSource, 'inherit')
  assert.deepEqual(settings.notes, { [targetDemoId]: true, [targetExtraId]: false })
  assert.equal(settings.notesGlobal, true)
  assert.equal(settings.memory.books[targetDemoId], 'on')
  assert.equal(settings.memory.bookReaders?.[targetDemoId], 'off')
  assert.equal(settings.roles.enabled, false)
  assert.equal(settings.roles.playPrompt, false)
  assert.equal(settings.roles.playPrompts[targetDemoId], true)
  assert.equal(settings.autoApplyNotes, true)
})

test('backup_restore_ignores_invalid_companion_fields_and_keeps_other_settings', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceDemoId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  const backup = await source.backupExport()
  await rewriteCompanion(backup.path, {
    notes: { [sourceDemoId]: 'yes' },
    notesGlobal: 'yes',
    memory: { mode: 'unknown', books: { [sourceDemoId]: 'maybe' } },
    roles: { enabled: 'no', books: { [sourceDemoId]: 'weird' }, playPrompt: 'no' },
    autoApplyNotes: 'no',
  })
  await copyBooks(sourceLibrary, targetLibrary, ['demo.txt'])
  await writeFile(join(targetLibrary, 'extra.txt'), '目标独有的书。', 'utf8')
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const targetState = await target.configureLibrary({ path: targetLibrary })
  const targetDemoId = targetState.books.find(book => book.title === 'demo')!.id
  const targetExtraId = targetState.books.find(book => book.title === 'extra')!.id
  await target.memory({ action: 'setMode', mode: 'on' })
  await target.role({ action: 'setBookSource', bookId: targetDemoId, source: 'default' })
  await target.role({ action: 'setPlayPrompt', enabled: false })
  await target.setNoteContext({ bookId: targetExtraId, enabled: true })
  await target.role({ action: 'setBookSource', bookId: targetExtraId, source: 'book' })

  const restored = await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  assert.equal(restored.matched, 1)
  const settings = await loadCompanionSettings(targetData)
  assert.equal(settings.memory.mode, 'on', '非法记忆模式保留当前值')
  assert.equal(settings.memory.books[targetDemoId], undefined)
  assert.equal(settings.roles.books[targetDemoId], undefined)
  assert.equal(settings.roles.playPrompt, false, '缺失字段保留当前值')
  assert.equal(settings.notes[targetDemoId], undefined)
  assert.equal(settings.notesGlobal, false)
  assert.equal(settings.autoApplyNotes, false)
  assert.equal(settings.notes[targetExtraId], true, '未匹配书籍的设置保留')
  assert.equal(settings.roles.books[targetExtraId], 'book', '未匹配书籍的设置保留')
})
