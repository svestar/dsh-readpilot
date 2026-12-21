import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createReaderApi } from '../src/host/app.ts'
import { enqueueWrite } from '../src/host/lib/write-queue.ts'
import { NOTES_MARKER } from '../src/host/lib/notes-paths.ts'
import { assertArchiveLimits } from '../src/host/modules/backup/manifest.ts'
import { restoreBackup } from '../src/host/modules/backup/index.ts'
import { notesPath } from '../src/host/modules/notes/store.ts'
import { scanLibrary } from '../src/host/modules/library/book.ts'
import { loadLibraryIndex, reconcileBooks } from '../src/host/modules/library/index-store.ts'
import { fakeContext } from './support/api-helpers.ts'

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

async function makeRoot(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-backup-safety-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const [sourceLibrary, sourceData, targetLibrary, targetData] = ['source-books', 'source-data', 'target-books', 'target-data'].map(name => join(root, name))
  await Promise.all([mkdir(sourceLibrary, { recursive: true }), mkdir(targetLibrary, { recursive: true })])
  await writeFile(join(sourceLibrary, 'demo.txt'), '第一章 开始\n\n迁移测试内容。', 'utf8')
  return { sourceLibrary, sourceData, targetLibrary, targetData }
}

function archiveOf(names: string[]) {
  const files = Object.fromEntries(names.map(name => [name, { name, dir: name.endsWith('/'), _data: { uncompressedSize: 1 } }]))
  return { files } as any
}

test('backup_archive_allows_double_dot_inside_name_and_rejects_traversal', () => {
  assert.doesNotThrow(() => assertArchiveLimits(archiveOf([
    'data/',
    'data/notes/Chapter-1..2-abcdefgh/.book.json',
    'library-notes/a..b/book.md',
  ])))
  for (const name of ['../x', 'data/../x', '/abs/x', 'C:\\x', 'data\\x', 'a//b', '..']) {
    assert.throws(() => assertArchiveLimits(archiveOf([name])), /非法路径/, name)
  }
})

test('backup_restore_accepts_long_note_dir_name_with_double_dot', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  // 书名含连续点时，长笔记目录名也带 `..`；旧的整名字串检查会误判为非法路径。
  const bookFile = 'Chapter-1..2.txt'
  await writeFile(join(sourceLibrary, bookFile), '第一章 连续点\n\n书名里的两个点。', 'utf8')
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books
    .find(book => book.title === 'Chapter-1..2')!.id
  await source.handleRpc('noteFiles', {
    action: 'create',
    bookId: sourceBookId,
    kind: 'book',
    title: '整书笔记',
    body: '带连续点目录的长笔记',
  })
  const backup = await source.backupExport()
  const zip = await JSZip.loadAsync(await readFile(backup.path))
  assert.ok(Object.keys(zip.files).some(name => name.includes('..')), '备份里应有一条含连续点的路径')
  await copyFile(join(sourceLibrary, bookFile), join(targetLibrary, bookFile))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const restored = await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  assert.equal(restored.matched, 1)
  assert.equal(restored.longNotes, 1)
  const targetBookId = (await target.state()).books.find(book => book.title === 'Chapter-1..2')!.id
  const list = await target.handleRpc('noteFiles', { action: 'list', bookId: targetBookId })
  assert.equal(list.value.notes[0].title, '整书笔记')
})

test('backup_restore_keeps_user_notes_directory_scannable', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.handleRpc('noteFiles', {
    action: 'create',
    bookId: sourceBookId,
    kind: 'book',
    title: '备份里的长笔记',
    body: '应当跳过而不是污染用户目录',
  })
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const userNotes = join(targetLibrary, 'notes')
  await mkdir(userNotes, { recursive: true })
  const userBook = join(userNotes, 'book.md')
  await writeFile(userBook, '# 用户自己的书\n\n用户正文。\n', 'utf8')

  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const restored = await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  assert.equal(restored.matched, 1)
  assert.equal(restored.longNotes, 0, '用户目录里不恢复长笔记')
  assert.equal(await readFile(userBook, 'utf8'), '# 用户自己的书\n\n用户正文。\n')
  await assert.rejects(stat(join(userNotes, NOTES_MARKER)), '不得给用户目录写插件标记')
  const state = await target.state()
  assert.ok(state.books.some(book => book.path.endsWith(join('notes', 'book.md'))), '用户目录里的书仍在书库中')
})

test('backup_restore_adopts_empty_notes_dir', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.handleRpc('noteFiles', {
    action: 'create',
    bookId: sourceBookId,
    kind: 'book',
    title: '空目录里的长笔记',
    body: '空的无标记目录应当被接管',
  })
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const notesRoot = join(targetLibrary, 'notes')
  await mkdir(notesRoot, { recursive: true })
  assert.deepEqual(await readdir(notesRoot), [], '目标 notes/ 是空的无标记目录')

  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const restored = await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  assert.equal(restored.matched, 1)
  assert.equal(restored.longNotes, 1, '空的无标记目录可接管，长笔记不应被丢弃')
  assert.equal(await readFile(join(notesRoot, NOTES_MARKER), 'utf8'), 'dsh-readpilot notes\n')
  const targetBookId = (await target.state()).books.find(book => book.path.endsWith('target.txt'))!.id
  const list = await target.handleRpc('noteFiles', { action: 'list', bookId: targetBookId })
  assert.equal(list.value.notes[0].title, '空目录里的长笔记')
})

test('backup_restore_progress_write_shares_queue_with_saving_progress', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.saveReadingProgress({ bookId: sourceBookId, chapterId: 'c001', percent: 42 })
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const targetBookId = (await target.configureLibrary({ path: targetLibrary })).books[0].id
  await target.saveReadingProgress({ bookId: targetBookId, chapterId: 'c001', percent: 10 })
  const targetBooks = reconcileBooks(await scanLibrary(targetLibrary), await loadLibraryIndex(targetData))

  const progressPath = join(targetData, 'progress.json')
  const progressKey = `progress:${targetData}`
  const release = deferred()
  const holding = deferred()
  const held = enqueueWrite(progressKey, async () => {
    const progress = JSON.parse(await readFile(progressPath, 'utf8'))
    holding.resolve()
    await release.promise
    progress['concurrent-book'] = { chapterId: 'c999', updatedAt: 1 }
    await writeFile(progressPath, JSON.stringify(progress))
  })
  await holding.promise

  const queued = deferred()
  const restoring = restoreBackup(backup.path, targetData, targetLibrary, targetBooks, 'test', undefined, {
    afterDataEnqueue: key => { if (key === progressKey) queued.resolve() },
  })
  await queued.promise
  const pending = JSON.parse(await readFile(progressPath, 'utf8'))
  assert.equal(pending[targetBookId].percent, 10, '恢复的进度写入应排在并发保存之后')

  release.resolve()
  const [restored] = await Promise.all([restoring, held])
  assert.equal(restored.matched, 1)
  const final = JSON.parse(await readFile(progressPath, 'utf8'))
  assert.equal(final[targetBookId].percent, 42, '恢复的进度生效')
  assert.equal(final['concurrent-book'].chapterId, 'c999', '并发保存的进度保留')
})

test('backup_restore_rejects_corrupt_progress_before_writing', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.handleRpc('noteFiles', {
    action: 'create',
    bookId: sourceBookId,
    kind: 'book',
    title: '不应恢复的长笔记',
    body: '损坏时必须在写入前中止',
  })
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const targetBookId = (await target.configureLibrary({ path: targetLibrary })).books[0].id
  const metaPath = join(targetData, 'library-meta.json')
  const meta = `{"tags":{"${targetBookId}":["本地标签"]}}\n`
  await writeFile(metaPath, meta, 'utf8')
  const progressPath = join(targetData, 'progress.json')
  const broken = '{"book-1":{"chapterId":'
  await writeFile(progressPath, broken, 'utf8')

  await assert.rejects(target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary }), (error: any) => {
    assert.equal(error.code, 'data-corrupt')
    assert.match(error.message, /progress\.json/)
    assert.match(error.message, /已保留恢复前快照/)
    return true
  })
  assert.equal(await readFile(progressPath, 'utf8'), broken, '损坏的进度文件不得被当成 {} 覆盖')
  assert.equal(await readFile(metaPath, 'utf8'), meta, '中止发生在任何写入之前，标签保持原样')
  await assert.rejects(stat(join(targetLibrary, 'notes')), (error: any) => error?.code === 'ENOENT')
})

test('backup_restore_rejects_corrupt_library_meta_before_writing', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  await source.configureLibrary({ path: sourceLibrary })
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  await target.configureLibrary({ path: targetLibrary })
  const progressPath = join(targetData, 'progress.json')
  const progress = '{"local-book":{"chapterId":"c001","percent":10}}\n'
  await writeFile(progressPath, progress, 'utf8')
  const metaPath = join(targetData, 'library-meta.json')
  const broken = '{"tags":'
  await writeFile(metaPath, broken, 'utf8')

  await assert.rejects(target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary }), (error: any) => {
    assert.equal(error.code, 'data-corrupt')
    assert.match(error.message, /library-meta\.json/)
    assert.match(error.message, /已保留恢复前快照/)
    return true
  })
  assert.equal(await readFile(metaPath, 'utf8'), broken, '损坏的元信息不得被当成 {} 覆盖')
  assert.equal(await readFile(progressPath, 'utf8'), progress, '校验失败时进度尚未写入')
})

test('backup_restore_rejects_corrupt_companion', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  await source.configureLibrary({ path: sourceLibrary })
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  await target.configureLibrary({ path: targetLibrary })
  const companionPath = join(targetData, 'companion.json')
  const broken = '{"notes":'
  await writeFile(companionPath, broken, 'utf8')

  await assert.rejects(target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary }), (error: any) => {
    assert.equal(error.code, 'data-corrupt')
    assert.match(error.message, /companion\.json/)
    assert.match(error.message, /已保留恢复前快照/)
    return true
  })
  assert.equal(await readFile(companionPath, 'utf8'), broken, '损坏的伴读设置不得被写成默认设置')
})

test('backup_restore_presets_write_shares_prompt_queue', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  await source.configureLibrary({ path: sourceLibrary })
  const backupPresets = '{"version":5,"overrides":{"custom":{"title":"自定义","template":"模板"}},"hidden":[]}\n'
  await writeFile(join(sourceData, 'presets.json'), backupPresets, 'utf8')
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  await target.configureLibrary({ path: targetLibrary })
  const presetsFile = join(targetData, 'presets.json')
  const localPresets = '{"version":5,"overrides":{},"hidden":[]}\n'
  await writeFile(presetsFile, localPresets, 'utf8')

  const release = deferred()
  const holding = deferred()
  const held = enqueueWrite(presetsFile, async () => {
    holding.resolve()
    await release.promise
  })
  await holding.promise

  const queued = deferred()
  const restoring = restoreBackup(backup.path, targetData, targetLibrary, [], 'test', undefined, {
    afterDataEnqueue: key => { if (key === presetsFile) queued.resolve() },
  })
  await queued.promise
  assert.equal(await readFile(presetsFile, 'utf8'), localPresets, '恢复的预设写入应排在提示词队列里')

  release.resolve()
  await Promise.all([restoring, held])
  assert.equal(await readFile(presetsFile, 'utf8'), backupPresets)
})

test('backup_restore_short_notes_write_shares_note_queue', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.handleRpc('notes', {
    action: 'add',
    bookId: sourceBookId,
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '迁移测试内容',
    note: '备份批注',
  })
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const targetBookId = (await target.configureLibrary({ path: targetLibrary })).books[0].id
  const targetBooks = reconcileBooks(await scanLibrary(targetLibrary), await loadLibraryIndex(targetData))
  const noteFile = notesPath(targetData, targetBookId)
  await mkdir(join(targetData, 'notes'), { recursive: true })
  const local = JSON.stringify([{ id: 'note-local', bookId: targetBookId, note: '本地批注', createdAt: 1 }])
  await writeFile(noteFile, local, 'utf8')

  const release = deferred()
  const holding = deferred()
  const held = enqueueWrite(noteFile, async () => {
    const notes = JSON.parse(await readFile(noteFile, 'utf8'))
    holding.resolve()
    await release.promise
    notes.push({ id: 'note-concurrent', bookId: targetBookId, note: '并发批注', createdAt: 2 })
    await writeFile(noteFile, JSON.stringify(notes))
  })
  await holding.promise

  const queued = deferred()
  const restoring = restoreBackup(backup.path, targetData, targetLibrary, targetBooks, 'test', undefined, {
    afterNotesEnqueue: key => { if (key === noteFile) queued.resolve() },
  })
  await queued.promise
  assert.equal(await readFile(noteFile, 'utf8'), local, '恢复的批注写入应排在并发保存之后')

  release.resolve()
  const [restored] = await Promise.all([restoring, held])
  assert.equal(restored.notes, 1)
  assert.deepEqual(JSON.parse(await readFile(noteFile, 'utf8')).map((note: any) => note.note), ['备份批注'])
})

test('backup_restore_long_notes_write_shares_book_queue', async t => {
  const { sourceLibrary, sourceData, targetLibrary, targetData } = await makeRoot(t)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: sourceData })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.handleRpc('noteFiles', {
    action: 'create',
    bookId: sourceBookId,
    kind: 'book',
    title: '整书笔记',
    body: '备份长笔记',
  })
  const backup = await source.backupExport()
  await copyFile(join(sourceLibrary, 'demo.txt'), join(targetLibrary, 'target.txt'))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: targetData })
  const targetBookId = (await target.configureLibrary({ path: targetLibrary })).books[0].id
  const targetBooks = reconcileBooks(await scanLibrary(targetLibrary), await loadLibraryIndex(targetData))
  const notesRoot = join(targetLibrary, 'notes')
  await mkdir(notesRoot, { recursive: true })
  await writeFile(join(notesRoot, NOTES_MARKER), 'dsh-readpilot notes\n', 'utf8')
  const key = `${notesRoot}::${targetBookId}`

  const release = deferred()
  const holding = deferred()
  const held = enqueueWrite(key, async () => {
    holding.resolve()
    await release.promise
    const dir = join(notesRoot, 'concurrent-book')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, '.book.json'), JSON.stringify({ version: 1, bookId: targetBookId, title: '并发' }), 'utf8')
    await writeFile(join(dir, 'book.md'), '并发长笔记\n', 'utf8')
  })
  await holding.promise

  const queued = deferred()
  const restoring = restoreBackup(backup.path, targetData, targetLibrary, targetBooks, 'test', undefined, {
    afterNotesEnqueue: hookKey => { if (hookKey === key) queued.resolve() },
  })
  await queued.promise
  assert.deepEqual(await readdir(notesRoot), [NOTES_MARKER], '恢复的长笔记写入应排在并发编辑之后')

  release.resolve()
  const [restored] = await Promise.all([restoring, held])
  assert.equal(restored.longNotes, 1)
  const dirs = (await readdir(notesRoot)).filter(name => name !== NOTES_MARKER)
  assert.equal(dirs.length, 1, '恢复按队列覆盖同一本书的笔记目录')
  assert.match(await readFile(join(notesRoot, dirs[0], 'book.md'), 'utf8'), /备份长笔记/)
})
