import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { createReaderApi } from '../src/host/app.ts'
import { contentKeyFor, legacyContentKeyFor } from '../src/host/modules/library/book.ts'
import {
  emptyLibraryIndex,
  loadLibraryIndex,
  reconcileBooks,
  saveLibraryIndex,
  type LibraryRecord,
} from '../src/host/modules/library/index-store.ts'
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
