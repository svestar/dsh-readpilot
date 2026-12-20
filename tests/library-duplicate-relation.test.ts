import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rename, rm, stat as fsStat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createReaderApi } from '../src/host/app.ts'
import { bookIdFor, contentKeyFor, legacyContentKeyFor } from '../src/host/modules/library/book.ts'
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

const DUPLICATE_CONTENT = 'same duplicate content'

function settingsFor(libraryDir: string | null): () => Promise<Settings> {
  return async () => ({ libraryDir, workspaceId: null, workspaceLanguage: 'zh' })
}

async function libraryFixture(t: any, prefix: string) {
  const root = await mkdtemp(join(tmpdir(), prefix))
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
    size: DUPLICATE_CONTENT.length,
    mtimeMs,
    ...(duplicateOf ? { duplicateOf } : {}),
  }
}

function book(id: string, contentKey: string, path: string, mtimeMs: number) {
  return {
    id,
    title: id,
    path,
    format: 'txt' as const,
    supported: true,
    size: DUPLICATE_CONTENT.length,
    mtimeMs,
    contentKey,
  }
}

function errorWithCode(message: string, code: string): Error {
  return Object.assign(new Error(message), { code })
}

test('reconcile_vanished_primary_releases_duplicate_relation', () => {
  const index = emptyLibraryIndex()
  index.records.primary = record('primary', 'old', '/primary.txt', 1)
  index.records.copy = record('copy', 'new', '/copy.txt', 2, 'primary')
  const copy = book('copy', 'new', '/copy.txt', 2)
  const kept = reconcileBooks([copy], index)
  assert.equal(kept[0].duplicateOf, 'primary', '未确认消失时保留未扫描主关系')
  const released = reconcileBooks([copy], index, undefined, { missingBookIds: new Set(['primary']) })
  assert.equal(released[0].duplicateOf, undefined, '确认消失后释放副本关系')
  assert.equal(index.records.copy.duplicateOf, undefined)
  assert.equal(index.records.primary?.vanished, true, '确认消失的主旧记录保留为可复用 tombstone')
  assert.equal(index.records.primary?.contentKey, 'old', 'tombstone 保留内容键供恢复复用原 id')
  assert.equal(index.records.primary?.duplicateOf, undefined)
})

test('vanished_primary_promotes_surviving_copy_and_drops_stale_record', () => {
  const index = emptyLibraryIndex()
  index.records.primary = record('primary', 'key', '/primary.txt', 1)
  index.records.copyA = record('copyA', 'key', '/a.txt', 2, 'primary')
  index.records.copyB = record('copyB', 'key', '/b.txt', 3, 'primary')
  const result = reconcileBooks(
    [book('copyA', 'key', '/a.txt', 2), book('copyB', 'key', '/b.txt', 3)],
    index,
    undefined,
    { missingBookIds: new Set(['primary']) },
  )
  const canonical = result.find(item => !item.duplicateOf)!
  const duplicate = result.find(item => item.duplicateOf)!
  assert.equal(canonical.id, 'copyA')
  assert.equal(duplicate.duplicateOf, 'copyA')
  assert.equal(index.records.primary?.vanished, true, '旧主记录保留为 tombstone，不再删除')
})

test('missing_primary_releases_copy_duplicate_and_cleans_stale_record', async t => {
  const { library, dataDir } = await libraryFixture(t, 'dsh-readpilot-missing-primary-')
  const primaryPath = join(library, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([
    writeFile(primaryPath, DUPLICATE_CONTENT, 'utf8'),
    writeFile(copyPath, DUPLICATE_CONTENT, 'utf8'),
  ])
  const key = await contentKeyFor(copyPath, Buffer.byteLength(DUPLICATE_CONTENT), 'txt')
  const index = emptyLibraryIndex()
  index.records.primary = record('primary', key, primaryPath, 1)
  index.records.copy = record('copy', key, copyPath, 2, 'primary')
  await saveLibraryIndex(dataDir, index)
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  t.after(() => scan.dispose())

  const initial = await scan.books()
  assert.equal(initial.find(item => item.id === 'copy')?.duplicateOf, 'primary')
  await rm(primaryPath)
  scan.invalidate()
  const books = await scan.books()
  assert.equal(books.length, 1, '已删除的主记录不再出现在书目中')
  assert.equal(books[0].id, 'copy')
  assert.equal(books[0].duplicateOf, undefined, '主记录文件已删除时释放副本关系')
  const saved = await loadLibraryIndex(dataDir)
  assert.equal(saved.records.primary?.vanished, true, '确认消失的主记录保留为可复用 tombstone')
  assert.equal(saved.records.primary?.duplicateOf, undefined)
  assert.equal(saved.records.copy.duplicateOf, undefined)
})

test('accessible_unscanned_primary_keeps_duplicate_relation', async t => {
  const { library, dataDir } = await libraryFixture(t, 'dsh-readpilot-unscanned-primary-')
  const primaryDir = join(library, 'a', 'b', 'c', 'd')
  await mkdir(primaryDir, { recursive: true })
  const primaryPath = join(primaryDir, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([
    writeFile(primaryPath, DUPLICATE_CONTENT, 'utf8'),
    writeFile(copyPath, DUPLICATE_CONTENT, 'utf8'),
  ])
  const key = await contentKeyFor(copyPath, Buffer.byteLength(DUPLICATE_CONTENT), 'txt')
  const index = emptyLibraryIndex()
  index.records.primary = record('primary', key, primaryPath, 1)
  index.records.copy = record('copy', key, copyPath, 2, 'primary')
  await saveLibraryIndex(dataDir, index)
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  t.after(() => scan.dispose())

  const books = await scan.books()
  assert.equal(books.length, 1, '超深目录的主记录本轮不在扫描结果中')
  assert.equal(books[0].id, 'copy')
  assert.equal(books[0].duplicateOf, 'primary', '主记录仍可访问时保留关系等待下一轮')
  const saved = await loadLibraryIndex(dataDir)
  assert.ok(saved.records.primary, '可访问的未扫描主记录不被清理')
  assert.equal(saved.records.copy.duplicateOf, 'primary')
})

test('backup_restore_matches_copy_after_primary_file_deleted', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-backup-orphan-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const content = Buffer.concat([Buffer.alloc(70 * 1024, 0x41), Buffer.from('MIDDLE'), Buffer.alloc(70 * 1024, 0x42)])
  const sourceLibrary = join(root, 'source-books')
  const targetLibrary = join(root, 'target-books')
  await Promise.all([
    mkdir(sourceLibrary, { recursive: true }),
    mkdir(targetLibrary, { recursive: true }),
  ])
  const sourceFile = join(sourceLibrary, 'novel.txt')
  await writeFile(sourceFile, content)
  const source = createReaderApi({ ctx: fakeContext() as any, dataDir: join(root, 'source-data') })
  const sourceBookId = (await source.configureLibrary({ path: sourceLibrary })).books[0].id
  await source.setBookTags({ bookId: sourceBookId, tags: ['孤儿副本'] })
  await source.saveReadingProgress({ bookId: sourceBookId, chapterId: 'c001', percent: 42 })
  const backup = await source.backupExport()
  const oldKey = await legacyContentKeyFor(sourceFile, content.length)
  assert.notEqual(oldKey, await contentKeyFor(sourceFile, content.length, 'txt'))
  const zip = await JSZip.loadAsync(await readFile(backup.path))
  const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'))
  manifest.books = manifest.books.map((item: any) => ({ ...item, contentKey: oldKey }))
  zip.file('manifest.json', `${JSON.stringify(manifest)}\n`)
  await writeFile(backup.path, await zip.generateAsync({ type: 'nodebuffer' }))

  const primaryPath = join(targetLibrary, 'primary.txt')
  const copyPath = join(targetLibrary, 'copy.txt')
  await Promise.all([writeFile(primaryPath, content), writeFile(copyPath, content)])
  await utimes(copyPath, new Date(1), new Date(1))
  await utimes(primaryPath, new Date(2), new Date(2))
  const target = createReaderApi({ ctx: fakeContext() as any, dataDir: join(root, 'target-data') })
  const seed = await target.configureLibrary({ path: targetLibrary })
  const primaryBook = seed.books.find(item => item.title === 'primary')!
  const copyBook = seed.books.find(item => item.title === 'copy')!
  assert.equal(copyBook.duplicateOf, primaryBook.id, '主记录较新时副本指向主记录')
  await rm(primaryPath)

  const restored = await target.backupRestore({ archivePath: backup.path, libraryPath: targetLibrary })
  assert.equal(restored.matched, 1, '旧备份在主记录已删除后仍匹配剩余副本')
  assert.equal(restored.skipped, 0)
  const state = await target.state()
  assert.equal(state.books.length, 1)
  assert.equal(state.books[0].duplicateOf, undefined)
  assert.equal(state.books[0].id, copyBook.id)
  assert.equal(state.progress[copyBook.id].percent, 42)
  assert.deepEqual(state.tags[copyBook.id], ['孤儿副本'])
})

test('revived_tombstone_keeps_live_copy', async t => {
  const { library, dataDir } = await libraryFixture(t, 'dsh-readpilot-revived-tombstone-')
  const primaryPath = join(library, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([
    writeFile(primaryPath, DUPLICATE_CONTENT, 'utf8'),
    writeFile(copyPath, DUPLICATE_CONTENT, 'utf8'),
  ])
  await utimes(copyPath, new Date(1), new Date(1))
  await utimes(primaryPath, new Date(2), new Date(2))
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  t.after(() => scan.dispose())
  const initial = await scan.books()
  const primary = initial.find(item => !item.duplicateOf)!
  const copy = initial.find(item => item.duplicateOf)!
  assert.equal(copy.duplicateOf, primary.id)

  await rm(primaryPath)
  scan.invalidate()
  const promoted = await scan.books()
  assert.deepEqual(promoted.map(item => item.id), [copy.id], '主记录消失后只保留提升的副本')
  assert.equal(promoted[0].duplicateOf, undefined)

  await writeFile(primaryPath, DUPLICATE_CONTENT, 'utf8')
  scan.invalidate()
  const revived = await scan.books()
  const restored = revived.find(item => item.path === primaryPath)!
  assert.equal(restored.id, primary.id, '恢复文件按路径复用 tombstone id')
  assert.equal(revived.find(item => item.id === copy.id)!.duplicateOf, undefined, '仍存活的主记录保持 canonical')
  assert.equal(restored.duplicateOf, copy.id, '复活记录成为存活副本的副本')
  const saved = await loadLibraryIndex(dataDir)
  assert.equal(saved.records[copy.id].duplicateOf, undefined)
  assert.equal(saved.records[primary.id].duplicateOf, copy.id)
})

test('fallback_id_avoids_migrated_tombstone', async t => {
  const { library, dataDir } = await libraryFixture(t, 'dsh-readpilot-id-collision-')
  const pPath = join(library, 'p.txt')
  const qPath = join(library, 'q.txt')
  await writeFile(pPath, DUPLICATE_CONTENT, 'utf8')
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  t.after(() => scan.dispose())
  const originalId = (await scan.books())[0].id
  assert.equal(originalId, bookIdFor(pPath))

  await rm(pPath)
  scan.invalidate()
  assert.deepEqual(await scan.books(), [])
  await writeFile(qPath, DUPLICATE_CONTENT, 'utf8')
  scan.invalidate()
  assert.deepEqual((await scan.books()).map(item => item.id), [originalId], '同内容记录迁移到 q 复用原 id')

  await writeFile(pPath, 'different content at p', 'utf8')
  scan.invalidate()
  const books = await scan.books()
  const atP = books.find(item => item.path === pPath)!
  const atQ = books.find(item => item.path === qPath)!
  assert.equal(atQ.id, originalId)
  assert.notEqual(atP.id, atQ.id, '回退分配的 id 不与已迁移记录重复')
  assert.deepEqual(Object.keys((await loadLibraryIndex(dataDir)).records).sort(), [atP.id, atQ.id].sort(), '两条记录都保留在索引中')
})

test('fallback_id_unique_after_recreate', async t => {
  const { library, dataDir } = await libraryFixture(t, 'dsh-readpilot-id-collision-rename-')
  const pPath = join(library, 'p.txt')
  const renamedPath = join(library, 'p-renamed.txt')
  await writeFile(pPath, DUPLICATE_CONTENT, 'utf8')
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  t.after(() => scan.dispose())
  const originalId = (await scan.books())[0].id

  await rename(pPath, renamedPath)
  scan.invalidate()
  assert.equal((await scan.books())[0].id, originalId, '改名沿用原 id')

  await writeFile(pPath, 'recreated content at p', 'utf8')
  scan.invalidate()
  const books = await scan.books()
  assert.equal(books.length, 2)
  assert.equal(books.find(item => item.path === renamedPath)!.id, originalId)
  assert.notEqual(books.find(item => item.path === pPath)!.id, originalId, '新建文件不复用改名记录的 id')
  assert.equal(Object.keys((await loadLibraryIndex(dataDir)).records).length, 2)
})

test('delete_primary_keeps_data_bearing_revived_copy', async t => {
  const { library, dataDir } = await libraryFixture(t, 'dsh-readpilot-delete-primary-')
  const primaryPath = join(library, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([writeFile(primaryPath, DUPLICATE_CONTENT), writeFile(copyPath, DUPLICATE_CONTENT)])
  await utimes(copyPath, new Date(1), new Date(1))
  await utimes(primaryPath, new Date(2), new Date(2))
  const api = createReaderApi({ ctx: fakeContext() as any, dataDir })
  t.after(() => api.dispose())
  const seeded = await api.configureLibrary({ path: library })
  const primary = seeded.books.find(item => !item.duplicateOf)!
  const copy = seeded.books.find(item => item.duplicateOf)!
  await api.setBookTags({ bookId: primary.id, tags: ['保留'] })
  await api.saveReadingProgress({ bookId: primary.id, chapterId: 'c001', percent: 42 })

  await rm(primaryPath)
  assert.equal((await api.rescan()).books[0].id, copy.id, '主记录文件删除后副本提升')
  await writeFile(primaryPath, DUPLICATE_CONTENT)
  assert.equal((await api.rescan()).books.find(item => item.id === primary.id)?.duplicateOf, copy.id, '恢复的文件成为副本')

  const state = await api.deleteDuplicate({ bookId: copy.id })
  assert.deepEqual(state.books.map(item => item.id), [primary.id], '删除无数据的主记录后只留有数据的副本')
  assert.deepEqual(state.tags[primary.id], ['保留'])
  assert.equal(state.progress[primary.id].percent, 42)
  await assert.rejects(fsStat(copyPath), { code: 'ENOENT' })
})

test('stale_probe_keeps_fresh_commit', async t => {
  const { library, dataDir } = await libraryFixture(t, 'dsh-readpilot-stale-probe-')
  const primaryPath = join(library, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await writeFile(primaryPath, DUPLICATE_CONTENT, 'utf8')
  const key = await contentKeyFor(primaryPath, Buffer.byteLength(DUPLICATE_CONTENT), 'txt')
  const index = emptyLibraryIndex()
  index.records.primary = record('primary', key, primaryPath, 2)
  index.records.copy = record('copy', key, copyPath, 1, 'primary')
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
      if (path === copyPath && !blocked) {
        blocked = true
        signalStarted()
        await probeGate
        throw errorWithCode('missing', 'ENOENT')
      }
      return fsStat(path)
    },
  })
  t.after(() => scan.dispose())

  const stale = scan.books({ fresh: true })
  await probeStarted
  await writeFile(copyPath, DUPLICATE_CONTENT, 'utf8')
  const committed = await scan.books({ fresh: true })
  assert.equal(committed.length, 2)
  assert.equal(committed.find(item => item.id === 'copy')?.duplicateOf, 'primary', '另一轮提交活跃记录与副本关系')

  releaseProbe()
  await stale
  const saved = await loadLibraryIndex(dataDir)
  assert.equal(saved.records.primary.vanished, undefined)
  assert.equal(saved.records.copy.vanished, undefined, '陈旧探测结果不覆盖已提交的活跃记录')
  assert.equal(saved.records.copy.duplicateOf, 'primary', '陈旧探测结果不释放副本关系')
})

test('repeated_non_permission_read_failure_retires_primary_after_second_round', async () => {
  const library = join(tmpdir(), 'dsh-readpilot-probe-library')
  const primaryPath = join(library, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  const index = emptyLibraryIndex()
  index.records.primary = record('primary', 'key', primaryPath, 2)
  index.records.copy = record('copy', 'key', copyPath, 1, 'primary')
  const coverage = {
    root: library,
    rootAccessible: true,
    truncated: false,
    visitedDirs: new Set([library]),
    excludedDirs: new Set<string>(),
    excludedPaths: new Set<string>(),
    unreadablePaths: new Map<string, string>(),
  }
  const ioError = async () => { throw errorWithCode('io error', 'EIO') }
  const first = await findMissingRecordIds(index, new Set([copyPath]), { coverage, stat: ioError })
  assert.deepEqual([...first.unreadable], ['primary'])
  assert.equal(first.errors[0].code, 'EIO')
  reconcileBooks([], index, undefined, { unreadableBookIds: first.unreadable })
  assert.equal(index.records.primary.unreadableRounds, 1)
  assert.equal(index.records.copy.duplicateOf, 'primary')

  const second = await findMissingRecordIds(index, new Set([copyPath]), { coverage, stat: ioError })
  reconcileBooks([], index, undefined, { unreadableBookIds: second.unreadable })
  assert.equal(index.records.primary.vanished, true)
  assert.equal(index.records.primary.unreadableRounds, undefined)
  assert.equal(index.records.copy.duplicateOf, undefined)
})
