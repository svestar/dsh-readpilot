import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rename, rm, stat as fsStat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { enqueueWrite } from '../src/host/lib/write-queue.ts'
import { NOTES_MARKER } from '../src/host/lib/notes-paths.ts'
import { bookIdFor, contentKeyFor, scanLibraryWithLegacyKeys } from '../src/host/modules/library/book.ts'
import {
  emptyLibraryIndex,
  loadLibraryIndex,
  reconcileBooks,
  saveLibraryIndex,
  type LibraryRecord,
} from '../src/host/modules/library/index-store.ts'
import { findMissingRecordIds } from '../src/host/modules/library/probe.ts'
import { createLibraryScan } from '../src/host/modules/library/scan.ts'
import type { Settings } from '../src/shared/contracts/library.ts'
import { fakeContext } from './support/api-helpers.ts'

const CONTENT = 'same content for library scan integrity'

function settingsFor(libraryDir: string | null): () => Promise<Settings> {
  return async () => ({ libraryDir, workspaceId: null, workspaceLanguage: 'zh' })
}

async function libraryFixture(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-integrity-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'books')
  const dataDir = join(root, 'data')
  await mkdir(library, { recursive: true })
  return { root, library, dataDir }
}

function record(id: string, contentKey: string, path: string, mtimeMs: number, duplicateOf?: string): LibraryRecord {
  return {
    bookId: id,
    contentKey,
    path,
    title: id,
    format: 'txt',
    size: CONTENT.length,
    mtimeMs,
    ...(duplicateOf ? { duplicateOf } : {}),
  }
}

function errorWithCode(message: string, code: string): Error {
  return Object.assign(new Error(message), { code })
}

test('root_unavailable_preserves_index_and_duplicate_relations', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const primaryPath = join(library, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([writeFile(primaryPath, CONTENT), writeFile(copyPath, CONTENT)])
  await utimes(copyPath, new Date(1), new Date(1))
  await utimes(primaryPath, new Date(2), new Date(2))
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  t.after(() => scan.dispose())
  const initial = await scan.books()
  const primary = initial.find(book => !book.duplicateOf)!
  const copy = initial.find(book => book.duplicateOf)!
  assert.equal(copy.duplicateOf, primary.id)
  const indexText = await readFile(join(dataDir, 'library-index.json'), 'utf8')

  const offline = `${library}-offline`
  await rename(library, offline)
  scan.invalidate()
  const books = await scan.books()
  assert.deepEqual(books.map(book => book.id).sort(), [primary.id, copy.id].sort(), '根不可访问时返回索引中的在校记录')
  assert.equal(books.find(book => book.id === copy.id)?.duplicateOf, primary.id, '根不可访问保留副本关系')
  assert.equal(await readFile(join(dataDir, 'library-index.json'), 'utf8'), indexText, '根不可访问不覆盖保存索引')
  const saved = await loadLibraryIndex(dataDir)
  assert.equal(saved.records[primary.id].vanished, undefined)
  assert.equal(saved.records[copy.id].duplicateOf, primary.id)

  await rename(offline, library)
  scan.invalidate()
  assert.equal((await scan.books()).length, 2, '根恢复后重新扫描')
})

test('eacces_and_ebusy_probe_errors_keep_records_and_relations', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const copyPath = join(library, 'copy.txt')
  await writeFile(copyPath, CONTENT)
  const key = await contentKeyFor(copyPath, Buffer.byteLength(CONTENT), 'txt')
  const primaryPath = join(library, 'primary.txt')
  const deniedPath = join(library, 'denied.txt')
  const index = emptyLibraryIndex()
  index.records.primary = record('primary', key, primaryPath, 2)
  index.records.copy = record('copy', key, copyPath, 1, 'primary')
  index.records.denied = record('denied', 'denied-key', deniedPath, 0)
  await saveLibraryIndex(dataDir, index)
  const errors: string[] = []
  const scan = createLibraryScan({
    dataDir,
    currentSettings: settingsFor(library),
    onProbeError: error => errors.push(error.code ?? 'unknown'),
    stat: async path => {
      if (path === primaryPath) throw errorWithCode('resource busy', 'EBUSY')
      if (path === deniedPath) throw errorWithCode('permission denied', 'EACCES')
      return fsStat(path)
    },
  })
  t.after(() => scan.dispose())

  const books = await scan.books({ fresh: true })
  assert.equal(books.find(book => book.id === 'copy')?.duplicateOf, 'primary', 'EBUSY 不释放副本关系')
  const saved = await loadLibraryIndex(dataDir)
  assert.equal(saved.records.primary.vanished, undefined)
  assert.equal(saved.records.denied.vanished, undefined)
  assert.deepEqual(errors.sort(), ['EACCES', 'EBUSY'])
})

test('blocking_missing_probe_does_not_hold_index_write_queue', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const stalePath = join(library, 'stale.txt')
  const index = emptyLibraryIndex()
  index.records.stale = record('stale', 'stale-key', stalePath, 1)
  await saveLibraryIndex(dataDir, index)
  let releaseProbe!: () => void
  const probeGate = new Promise<void>(resolve => { releaseProbe = resolve })
  let signalStarted!: () => void
  const probeStarted = new Promise<void>(resolve => { signalStarted = resolve })
  let blocked = false
  const scan = createLibraryScan({
    dataDir,
    currentSettings: settingsFor(library),
    stat: async path => {
      if (path === stalePath && !blocked) {
        blocked = true
        signalStarted()
        await probeGate
        throw errorWithCode('missing', 'ENOENT')
      }
      return fsStat(path)
    },
  })
  t.after(() => scan.dispose())

  const pending = scan.books({ fresh: true })
  await probeStarted
  let wrote = false
  const queued = enqueueWrite(`library-index:${dataDir}`, async () => { wrote = true })
  const finished = await Promise.race([
    queued.then(() => true),
    new Promise<boolean>(resolve => setTimeout(() => resolve(false), 100)),
  ])
  assert.equal(finished, true, '探测阻塞期间写队列仍可完成')
  assert.equal(wrote, true)
  releaseProbe()
  await Promise.all([pending, queued])
})

test('scan_rename_race_keeps_record_and_reuses_book_id', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const oldPath = join(library, 'old.txt')
  const newPath = join(library, 'new.txt')
  await writeFile(oldPath, CONTENT)
  let renameNext = false
  const scan = createLibraryScan({
    dataDir,
    currentSettings: settingsFor(library),
    afterWalk: async () => {
      if (!renameNext) return
      renameNext = false
      await rename(oldPath, newPath)
    },
  })
  t.after(() => scan.dispose())
  const initial = await scan.books()
  const bookId = initial[0].id
  assert.equal(initial[0].path, oldPath)

  renameNext = true
  scan.invalidate()
  const raced = await scan.books({ fresh: true })
  assert.equal(raced.length, 0, '改名竞态下新路径不在本轮走查结果中')
  const saved = await loadLibraryIndex(dataDir)
  assert.ok(saved.records[bookId], '走查后消失的候选不删除记录')
  assert.equal(saved.records[bookId].vanished, undefined, '走查后消失的候选留待下一轮确认')

  scan.invalidate()
  const recovered = await scan.books({ fresh: true })
  assert.equal(recovered.length, 1)
  assert.equal(recovered[0].id, bookId, '下一轮按内容复用原 bookId')
  assert.equal(recovered[0].path, newPath)
})

test('truncated_scan_keeps_unscanned_records_active', async t => {
  const { library } = await libraryFixture(t)
  const aPath = join(library, 'a.txt')
  const bPath = join(library, 'b.txt')
  await Promise.all([writeFile(aPath, CONTENT), writeFile(bPath, CONTENT)])
  const key = await contentKeyFor(aPath, Buffer.byteLength(CONTENT), 'txt')
  const index = emptyLibraryIndex()
  index.records.primary = record('primary', key, aPath, 2)
  index.records.copy = record('copy', key, bPath, 1, 'primary')
  const snapshot = await scanLibraryWithLegacyKeys(library, {
    maxFiles: 0,
    legacyIndex: Object.values(index.records),
  })
  assert.equal(snapshot.rootAccessible, true)
  assert.equal(snapshot.truncated, true)
  assert.equal(snapshot.books.length, 0)
  const probe = await findMissingRecordIds(index, new Set(), { coverage: snapshot })
  assert.equal(probe.vanished.size, 0, '截断扫描不判定消失')
  reconcileBooks(snapshot.books, index, snapshot.legacyKeys, {
    missingBookIds: probe.vanished,
    unreadableBookIds: probe.unreadable,
  })
  assert.equal(index.records.primary.vanished, undefined)
  assert.equal(index.records.copy.duplicateOf, 'primary')
})

test('empty_file_primary_releases_duplicate_and_retires_record', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const primaryPath = join(library, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([writeFile(primaryPath, CONTENT), writeFile(copyPath, CONTENT)])
  await utimes(copyPath, new Date(1), new Date(1))
  await utimes(primaryPath, new Date(2), new Date(2))
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  t.after(() => scan.dispose())
  const initial = await scan.books()
  const primary = initial.find(book => !book.duplicateOf)!
  const copy = initial.find(book => book.duplicateOf)!
  assert.equal(copy.duplicateOf, primary.id)

  await writeFile(primaryPath, '')
  scan.invalidate()
  const books = await scan.books()
  assert.deepEqual(books.map(book => book.id), [copy.id])
  assert.equal(books[0].duplicateOf, undefined, '空文件主记录释放副本关系')
  const saved = await loadLibraryIndex(dataDir)
  assert.equal(saved.records[primary.id].vanished, true)
  assert.equal(saved.records[primary.id].duplicateOf, undefined)
  assert.equal(saved.records[copy.id].duplicateOf, undefined)
})

test('directory_replaced_primary_releases_duplicate_and_retires_record', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const primaryPath = join(library, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([writeFile(primaryPath, CONTENT), writeFile(copyPath, CONTENT)])
  await utimes(copyPath, new Date(1), new Date(1))
  await utimes(primaryPath, new Date(2), new Date(2))
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  t.after(() => scan.dispose())
  const initial = await scan.books()
  const primary = initial.find(book => !book.duplicateOf)!
  const copy = initial.find(book => book.duplicateOf)!
  assert.equal(copy.duplicateOf, primary.id)

  await rm(primaryPath)
  await mkdir(primaryPath)
  scan.invalidate()
  const books = await scan.books()
  assert.deepEqual(books.map(book => book.id), [copy.id])
  assert.equal(books[0].duplicateOf, undefined, '主路径被目录替换时释放副本关系')
  const saved = await loadLibraryIndex(dataDir)
  assert.equal(saved.records[primary.id].vanished, true)
  assert.equal(saved.records[copy.id].duplicateOf, undefined)
})

test('excluded_directory_primary_releases_duplicate_and_retires_record', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const ownedDir = join(library, 'notes', '三体-abcdef12')
  await mkdir(ownedDir, { recursive: true })
  const primaryPath = join(ownedDir, 'fake.md')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([writeFile(primaryPath, CONTENT), writeFile(copyPath, CONTENT)])
  await utimes(copyPath, new Date(1), new Date(1))
  await utimes(primaryPath, new Date(2), new Date(2))
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  t.after(() => scan.dispose())
  const initial = await scan.books()
  const primary = initial.find(book => !book.duplicateOf)!
  const copy = initial.find(book => book.duplicateOf)!
  assert.equal(primary.path, primaryPath)
  assert.equal(copy.duplicateOf, primary.id)

  await writeFile(join(ownedDir, '.book.json'), '{"version":1,"bookId":"abcdef1234567890"}\n', 'utf8')
  await writeFile(join(library, 'notes', NOTES_MARKER), 'dsh-readpilot notes\n', 'utf8')
  scan.invalidate()
  const books = await scan.books()
  assert.deepEqual(books.map(book => book.id), [copy.id])
  assert.equal(books[0].duplicateOf, undefined, '主记录移入被扫描排除目录时释放副本关系')
  const saved = await loadLibraryIndex(dataDir)
  assert.equal(saved.records[primary.id].vanished, true)
})

test('restored_file_reuses_migrated_book_id_after_vanished_tombstone', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const oldPath = join(library, 'old.txt')
  const movedPath = join(library, 'moved.txt')
  await writeFile(oldPath, CONTENT)
  const api = createReaderApi({ ctx: fakeContext() as any, dataDir })
  t.after(() => api.dispose())
  const initial = await api.configureLibrary({ path: library })
  const oldId = initial.books[0].id
  await api.setBookTags({ bookId: oldId, tags: ['保留'] })

  await rename(oldPath, movedPath)
  const moved = await api.rescan()
  assert.equal(moved.books[0].id, oldId, '改名保留原 id')
  assert.notEqual(oldId, bookIdFor(movedPath), '迁移后的 id 不是新路径哈希')

  await rm(movedPath)
  const gone = await api.rescan()
  assert.equal(gone.books.length, 0)
  assert.equal((await loadLibraryIndex(dataDir)).records[oldId].vanished, true)

  await writeFile(movedPath, CONTENT)
  const restored = await api.rescan()
  assert.equal(restored.books.length, 1)
  assert.equal(restored.books[0].id, oldId, '恢复文件沿用原 bookId')
  assert.deepEqual(restored.tags[oldId], ['保留'])
})

test('vanished_record_tombstone_is_reused_by_content_key_at_new_path', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const oldPath = join(library, 'old.txt')
  const restoredPath = join(library, 'restored.txt')
  await writeFile(oldPath, CONTENT)
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  t.after(() => scan.dispose())
  const initial = await scan.books()
  const oldId = initial[0].id
  assert.notEqual(oldId, bookIdFor(restoredPath))

  await rm(oldPath)
  scan.invalidate()
  assert.equal((await scan.books()).length, 0)
  await writeFile(restoredPath, CONTENT)
  scan.invalidate()
  const restored = await scan.books()
  assert.equal(restored.length, 1)
  assert.equal(restored[0].id, oldId, '消失记录 tombstone 按内容键在新路径复用')
  assert.equal(restored[0].path, restoredPath)
})

test('root_unavailable_only_current_root', async t => {
  const { root, library, dataDir } = await libraryFixture(t)
  const otherDir = join(root, 'other-books')
  const offlineDir = join(root, 'other-books-offline')
  await mkdir(otherDir, { recursive: true })
  await writeFile(join(library, 'a.txt'), 'library a content', 'utf8')
  await writeFile(join(otherDir, 'b.txt'), 'other b content', 'utf8')
  let currentDir = library
  const scan = createLibraryScan({
    dataDir,
    currentSettings: async () => ({ libraryDir: currentDir, workspaceId: null, workspaceLanguage: 'zh' }),
  })
  t.after(() => scan.dispose())
  const firstRoot = await scan.books()
  assert.equal(firstRoot.length, 1)

  currentDir = otherDir
  scan.invalidate()
  const secondRoot = await scan.books()
  assert.equal(secondRoot.length, 1)
  assert.equal(secondRoot[0].path, join(otherDir, 'b.txt'))

  await rename(otherDir, offlineDir)
  scan.invalidate()
  const degraded = await scan.books()
  assert.deepEqual(degraded.map(book => book.path), [join(otherDir, 'b.txt')], '根不可访问只回退当前根的记录')

  await rename(offlineDir, otherDir)
  scan.invalidate()
  assert.equal((await scan.books()).length, 1)
})

test('parent_replaced_by_file_marks_vanished', async () => {
  const library = join(tmpdir(), 'dsh-readpilot-parent-file')
  const recordPath = join(library, 'sub', 'x.txt')
  const index = emptyLibraryIndex()
  index.records.x = record('x', 'x-key', recordPath, 1)
  const coverage = {
    root: library,
    rootAccessible: true,
    truncated: false,
    visitedDirs: new Set<string>(),
    excludedDirs: new Set<string>(),
    excludedPaths: new Set<string>(),
    unreadablePaths: new Map<string, string>(),
  }
  const probe = await findMissingRecordIds(index, new Set(), {
    coverage,
    stat: async path => {
      if (path === recordPath) throw errorWithCode('not a directory', 'ENOTDIR')
      return { isFile: () => true, size: 1 }
    },
  })
  assert.deepEqual([...probe.vanished], ['x'], '父路径已是普通文件时按缺失处理')
})
