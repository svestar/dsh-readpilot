import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises'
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
import { contentKeyFor, legacyContentKeyFor, MAX_LEGACY_KEY_BYTES, scanLibrary } from '../src/host/modules/library/book.ts'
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

const EPUB_SAMPLE_BYTES = 64 * 1024

function epubContent(): Buffer {
  return Buffer.concat([
    Buffer.from('HEAD'.repeat(EPUB_SAMPLE_BYTES)),
    Buffer.alloc(100 * 1024, 0x41),
    Buffer.from('TAIL'.repeat(EPUB_SAMPLE_BYTES)),
  ])
}

/** 独立复现升级前 EPUB 的首尾采样指纹。 */
function legacySampledKey(content: Buffer): string {
  const head = content.subarray(0, Math.min(content.length, EPUB_SAMPLE_BYTES))
  const tailSize = Math.min(Math.max(content.length - head.length, 0), EPUB_SAMPLE_BYTES)
  return createHash('sha256')
    .update(`size:${content.length}\n`)
    .update(head)
    .update(content.subarray(content.length - tailSize))
    .digest('hex')
}

async function makeEpubSource(t: any, content: Buffer, ext = 'epub') {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-epub-backup-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const sourceLibrary = join(root, 'source-books')
  await mkdir(sourceLibrary, { recursive: true })
  await writeFile(join(sourceLibrary, `novel.${ext}`), content)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: join(root, 'source-data') })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.handleRpc('notes', {
    action: 'add',
    bookId: sourceBookId,
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '迁移测试内容',
    note: '跨 PC 批注',
  })
  await source.saveReadingProgress({ bookId: sourceBookId, chapterId: 'c001', percent: 42 })
  await source.setBookTags({ bookId: sourceBookId, tags: ['迁移'] })
  const backup = await source.backupExport()
  return { root, sourceLibrary, sourceBookId, backup }
}

async function withManifestKey(archivePath: string, contentKey: string): Promise<void> {
  const zip = await JSZip.loadAsync(await readFile(archivePath))
  const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'))
  manifest.books = manifest.books.map((book: any) => ({ ...book, contentKey }))
  zip.file('manifest.json', `${JSON.stringify(manifest)}\n`)
  await writeFile(archivePath, await zip.generateAsync({ type: 'nodebuffer' }))
}

async function restoreEpubToRenamedTarget(t: any, root: string, archivePath: string, content: Buffer, name = 'renamed.epub') {
  const targetLibrary = join(root, 'target-books')
  await mkdir(targetLibrary, { recursive: true })
  await writeFile(join(targetLibrary, name), content)
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: join(root, 'target-data') })
  const restored = await target.backupRestore({ archivePath, libraryPath: targetLibrary })
  const state = await target.state()
  const targetBookId = state.books[0].id
  const notes = await target.handleRpc('notes', { action: 'list', bookId: targetBookId })
  return { restored, target, state, targetBookId, notes }
}

test('backup_restore_matches_epub_full_content_key', async t => {
  const content = epubContent()
  const { root, sourceLibrary, backup } = await makeEpubSource(t, content)
  const fullKey = await contentKeyFor(join(sourceLibrary, 'novel.epub'), content.length, 'epub')
  assert.match(fullKey, /^[0-9a-f]{64}$/)
  assert.equal(backup.manifest.books[0].contentKey, fullKey)

  const { restored, state, targetBookId, notes } = await restoreEpubToRenamedTarget(t, root, backup.path, content)
  assert.equal(restored.matched, 1)
  assert.equal(restored.skipped, 0)
  assert.equal(restored.notes, 1)
  assert.equal(notes.value.notes[0].note, '跨 PC 批注')
  assert.equal(state.progress[targetBookId].percent, 42)
  assert.deepEqual(state.tags[targetBookId], ['迁移'])
})

test('backup_restore_matches_legacy_sampled_epub_content_key', async t => {
  const content = epubContent()
  const { root, sourceLibrary, backup } = await makeEpubSource(t, content)
  const fullKey = await contentKeyFor(join(sourceLibrary, 'novel.epub'), content.length, 'epub')
  const oldKey = legacySampledKey(content)
  assert.notEqual(oldKey, fullKey)
  await withManifestKey(backup.path, oldKey)

  const { restored, state, targetBookId, notes } = await restoreEpubToRenamedTarget(t, root, backup.path, content)
  assert.equal(restored.matched, 1)
  assert.equal(restored.skipped, 0)
  assert.equal(restored.notes, 1)
  assert.equal(notes.value.notes[0].note, '跨 PC 批注')
  assert.equal(state.progress[targetBookId].percent, 42)
  assert.deepEqual(state.tags[targetBookId], ['迁移'])
})

test('backup_restore_matches_legacy_sampled_cross_format_text_target', async t => {
  const content = epubContent()
  const { root, backup } = await makeEpubSource(t, content, 'txt')
  assert.notEqual(legacySampledKey(content), await contentKeyFor(join(root, 'source-books', 'novel.txt'), content.length, 'txt'))
  await withManifestKey(backup.path, legacySampledKey(content))
  const { restored, state, targetBookId, notes } = await restoreEpubToRenamedTarget(t, root, backup.path, content, 'renamed.md')
  assert.equal(restored.matched, 1)
  assert.equal(restored.skipped, 0)
  assert.equal(restored.notes, 1)
  assert.equal(state.books[0].format, 'md')
  assert.equal(state.progress[targetBookId].percent, 42)
  assert.deepEqual(state.tags[targetBookId], ['迁移'])
  assert.equal(notes.value.notes[0].note, '跨 PC 批注')
  assert.equal(notes.value.notes[0].bookId, targetBookId)
})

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

test('backup_restore_matches_legacy_sampled_text_content_key', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-text-backup-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const content = epubContent()
  const sourceLibrary = join(root, 'source-books')
  await mkdir(sourceLibrary, { recursive: true })
  await writeFile(join(sourceLibrary, 'novel.txt'), content)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: join(root, 'source-data') })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.setBookTags({ bookId: sourceBookId, tags: ['文本迁移'] })
  await source.saveReadingProgress({ bookId: sourceBookId, chapterId: 'c001', percent: 42 })
  const backup = await source.backupExport()
  const fullKey = await contentKeyFor(join(sourceLibrary, 'novel.txt'), content.length, 'txt')
  const oldKey = legacySampledKey(content)
  assert.notEqual(oldKey, fullKey)
  await withManifestKey(backup.path, oldKey)

  const targetLibrary = join(root, 'target-books')
  await mkdir(targetLibrary, { recursive: true })
  await writeFile(join(targetLibrary, 'renamed.txt'), content)
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: join(root, 'target-data') })
  const restored = await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  assert.equal(restored.matched, 1)
  assert.equal(restored.skipped, 0)
  const state = await target.state()
  const targetBookId = state.books[0].id
  assert.equal(state.progress[targetBookId].percent, 42)
  assert.deepEqual(state.tags[targetBookId], ['文本迁移'])
})

test('backup_restore_skips_ambiguous_legacy_text_key_candidates', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-text-ambiguous-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const base = epubContent()
  const variant = (offset: number) => {
    const content = Buffer.from(base)
    content[EPUB_SAMPLE_BYTES + offset] ^= 0xff
    return content
  }
  const targetA = variant(16)
  const targetB = variant(32)
  const oldKey = legacySampledKey(base)
  assert.equal(legacySampledKey(targetA), oldKey)
  assert.equal(legacySampledKey(targetB), oldKey)
  const sourceLibrary = join(root, 'source-books')
  await mkdir(sourceLibrary, { recursive: true })
  await writeFile(join(sourceLibrary, 'novel.txt'), base)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: join(root, 'source-data') })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.setBookTags({ bookId: sourceBookId, tags: ['歧义'] })
  await source.saveReadingProgress({ bookId: sourceBookId, chapterId: 'c001', percent: 42 })
  const backup = await source.backupExport()
  await withManifestKey(backup.path, oldKey)

  const targetLibrary = join(root, 'target-books')
  await mkdir(targetLibrary, { recursive: true })
  await writeFile(join(targetLibrary, 'a.txt'), targetA)
  await writeFile(join(targetLibrary, 'b.txt'), targetB)
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: join(root, 'target-data') })
  const seed = await target.configureLibrary({ path: targetLibrary })
  const restored = await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  assert.equal(restored.matched, 0)
  assert.equal(restored.skipped, 1)
  assert.deepEqual(restored.ambiguous, [sourceBookId])
  const state = await target.state()
  assert.deepEqual(state.progress, {})
  for (const book of seed.books) assert.equal(state.tags[book.id], undefined)
})

test('backup_restore_matches_legacy_sampled_large_file', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-large-backup-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const size = MAX_LEGACY_KEY_BYTES + 1
  const [sourceLibrary, targetLibrary] = ['source-books', 'target-books'].map(name => join(root, name))
  await Promise.all([mkdir(sourceLibrary, { recursive: true }), mkdir(targetLibrary, { recursive: true })])
  const writeLarge = async (path: string) => {
    await writeFile(path, '第一章 开始\n\n大文件迁移测试。', 'utf8')
    await truncate(path, size)
  }
  const sourceFile = join(sourceLibrary, 'big.md')
  await writeLarge(sourceFile)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: join(root, 'source-data') })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.saveReadingProgress({ bookId: sourceBookId, chapterId: 'c001', percent: 42 })
  const backup = await source.backupExport()
  const oldKey = await legacyContentKeyFor(sourceFile, size)
  const fullKey = await contentKeyFor(sourceFile, size, 'md')
  assert.notEqual(oldKey, fullKey)
  await withManifestKey(backup.path, oldKey)

  await writeLarge(join(targetLibrary, 'renamed.md'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: join(root, 'target-data') })
  const restored = await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  assert.equal(restored.matched, 1)
  assert.equal(restored.skipped, 0)
  const state = await target.state()
  assert.equal(state.progress[state.books[0].id].percent, 42)
})
