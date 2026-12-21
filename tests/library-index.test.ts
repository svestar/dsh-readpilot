import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ReaderState, Settings } from '../src/shared/contracts/library.ts'
import { contentKeyFor, scanLibrary } from '../src/host/modules/library/book.ts'
import { createDuplicateService } from '../src/host/modules/library/duplicate.ts'
import {
  emptyLibraryIndex,
  loadLibraryIndex,
  reconcileBooks,
  saveLibraryIndex,
  type LibraryRecord,
} from '../src/host/modules/library/index-store.ts'
import { createLibraryScan, type LibraryScan } from '../src/host/modules/library/scan.ts'
import { enqueueWrite } from '../src/host/lib/write-queue.ts'

function settingsFor(libraryDir: string | null): () => Promise<Settings> {
  return async () => ({ libraryDir, workspaceId: null, workspaceLanguage: 'zh' })
}

function manualRecord(path: string): LibraryRecord {
  return { bookId: 'manual', contentKey: 'manual-key', path, title: 'Manual', format: 'txt', size: 1, mtimeMs: 1 }
}

const SAMPLE_BYTES = 64 * 1024

/** 独立复现升级前 EPUB 的首尾采样指纹，供迁移用例构造旧索引。 */
function legacySampledKey(content: Buffer): string {
  const head = content.subarray(0, Math.min(content.length, SAMPLE_BYTES))
  const tailSize = Math.min(Math.max(content.length - head.length, 0), SAMPLE_BYTES)
  const tail = content.subarray(content.length - tailSize)
  return createHash('sha256')
    .update(`size:${content.length}\n`)
    .update(head)
    .update(tail)
    .digest('hex')
}

function epubFixture(): Buffer {
  return Buffer.concat([
    Buffer.from('HEAD'.repeat(SAMPLE_BYTES)),
    Buffer.alloc(100 * 1024, 0x41),
    Buffer.from('TAIL'.repeat(SAMPLE_BYTES)),
  ])
}

async function libraryFixture(t: any) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'books')
  const dataDir = join(root, 'data')
  await mkdir(library, { recursive: true })
  return { library, dataDir }
}

function duplicateService(scan: LibraryScan, dataDir: string, libraryDir: string) {
  return createDuplicateService({
    dataDir,
    books: options => scan.books(options),
    currentSettings: settingsFor(libraryDir),
    notes: async () => [],
    noteFiles: async () => ({ records: [], certain: true }),
    progress: async () => ({}),
    sessions: async () => ({}),
    meta: async () => ({ tags: {}, status: {}, rating: {} }),
    invalidate: () => scan.invalidate(),
    state: async () => ({} as ReaderState),
  })
}

test('epub_content_key_hashes_full_content', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-identity-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = join(root, 'book.epub')
  const content = epubFixture()
  await writeFile(file, content)
  const full = await contentKeyFor(file, content.length, 'epub')
  assert.match(full, /^[0-9a-f]{64}$/)
  assert.notEqual(full, legacySampledKey(content))
  const changed = Buffer.from(content)
  changed[SAMPLE_BYTES + 16] ^= 0xff
  await writeFile(file, changed)
  assert.notEqual(await contentKeyFor(file, changed.length, 'epub'), full, '中间字节变化也改变 EPUB 指纹')
  assert.equal(legacySampledKey(changed), legacySampledKey(content), '旧采样只看首尾')
})

test('legacy_epub_index_record_keeps_book_id_after_rename', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'books')
  const dataDir = join(root, 'data')
  await mkdir(library, { recursive: true })
  const content = epubFixture()
  const newPath = join(library, 'renamed.epub')
  await writeFile(newPath, content)
  const index = emptyLibraryIndex()
  index.records.legacybook = {
    bookId: 'legacybook',
    contentKey: legacySampledKey(content),
    path: join(library, 'old.epub'),
    title: 'old',
    format: 'epub',
    size: content.length,
    mtimeMs: 1,
  }
  await saveLibraryIndex(dataDir, index)
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  const books = await scan.books()
  const newKey = await contentKeyFor(newPath, content.length, 'epub')
  assert.equal(books.length, 1)
  assert.equal(books[0].id, 'legacybook')
  assert.equal(books[0].path, newPath)
  assert.equal(books[0].contentKey, newKey)
  const saved = await loadLibraryIndex(dataDir)
  assert.equal(saved.records.legacybook.contentKey, newKey, '旧记录升级为全量指纹')
  assert.equal(saved.records.legacybook.path, newPath)
  await scan.dispose()
})

test('content_key_ignores_path_and_changes_with_content', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-identity-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const first = join(root, 'a.txt')
  const second = join(root, 'b.txt')
  await writeFile(first, 'same content', 'utf8')
  await writeFile(second, 'same content', 'utf8')
  assert.equal(await contentKeyFor(first, 12), await contentKeyFor(second, 12))
  await writeFile(second, 'other content', 'utf8')
  assert.notEqual(await contentKeyFor(first, 12), await contentKeyFor(second, 13))
})

test('corrupt_index_rebuilds_empty', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-identity-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'library-index.json'), '{not json', 'utf8')
  assert.deepEqual(await loadLibraryIndex(root), emptyLibraryIndex())
})

test('library_index_read_io_error_propagates', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-identity-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const indexFile = join(root, 'library-index.json')
  const index = emptyLibraryIndex()
  index.records.manual = manualRecord(join(root, 'manual.txt'))
  await writeFile(indexFile, JSON.stringify(index), 'utf8')
  const busy = Object.assign(new Error('resource busy'), { code: 'EBUSY' })
  await assert.rejects(
    () => loadLibraryIndex(root, { readText: async () => { throw busy } }),
    error => error === busy,
  )
  assert.deepEqual(JSON.parse(await readFile(indexFile, 'utf8')).records.manual, manualRecord(join(root, 'manual.txt')))
  const missing = Object.assign(new Error('missing'), { code: 'ENOENT' })
  assert.deepEqual(await loadLibraryIndex(root, { readText: async () => { throw missing } }), emptyLibraryIndex())
})

test('rename_reuses_book_id', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-identity-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const first = join(root, 'a.txt')
  await writeFile(first, 'stable content', 'utf8')
  const index = emptyLibraryIndex()
  const before = reconcileBooks(await scanLibrary(root), index)
  const id = before[0].id

  const renamed = join(root, 'renamed.txt')
  await rename(first, renamed)
  const after = reconcileBooks(await scanLibrary(root), index)
  assert.equal(after.length, 1)
  assert.equal(after[0].id, id)
  assert.equal(after[0].path, renamed)
})

test('duplicate_content_is_marked', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-identity-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'a.txt'), 'same duplicate content', 'utf8')
  await writeFile(join(root, 'b.txt'), 'same duplicate content', 'utf8')
  const index = emptyLibraryIndex()
  const books = reconcileBooks(await scanLibrary(root), index)
  assert.equal(books.length, 2)
  const canonical = books.find(book => !book.duplicateOf)!
  const duplicate = books.find(book => book.duplicateOf)!
  assert.equal(duplicate.duplicateOf, canonical.id)
})

test('invalidate_discards_stale_scan_commit', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'books')
  const dataDir = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'a.txt'), 'alpha content', 'utf8')
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const blocker = enqueueWrite(`library-index:${dataDir}`, () => gate)

  const stale = scan.books()
  await new Promise(resolve => setTimeout(resolve, 30))
  await writeFile(join(library, 'b.txt'), 'beta content', 'utf8')
  scan.invalidate()
  release()
  await blocker

  const books = await stale
  assert.deepEqual(books.map(book => book.title).sort(), ['a', 'b'])
  assert.deepEqual((await scan.books()).map(book => book.title).sort(), ['a', 'b'])
  assert.equal(Object.keys((await loadLibraryIndex(dataDir)).records).length, 2)
  await scan.dispose()
})

test('scan_reloads_latest_index_inside_queue', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'books')
  const dataDir = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'a.txt'), 'alpha content', 'utf8')
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  await scan.books()

  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const blocker = enqueueWrite(`library-index:${dataDir}`, () => gate)
  const writer = enqueueWrite(`library-index:${dataDir}`, async () => {
    const index = await loadLibraryIndex(dataDir)
    index.records.manual = manualRecord(join(root, 'manual.txt'))
    await saveLibraryIndex(dataDir, index)
  })

  const fresh = scan.books({ fresh: true })
  release()
  await Promise.all([blocker, writer, fresh])

  const index = await loadLibraryIndex(dataDir)
  assert.ok(index.records.manual)
  assert.equal(Object.keys(index.records).length, 2)
  await scan.dispose()
})

test('delete_duplicate_merges_latest_index', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'books')
  const dataDir = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'a.txt'), 'same duplicate content', 'utf8')
  await writeFile(join(library, 'b.txt'), 'same duplicate content', 'utf8')
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  const initial = await scan.books()
  const canonical = initial.find(book => !book.duplicateOf)!
  const duplicate = initial.find(book => book.duplicateOf)!

  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const blocker = enqueueWrite(`library-index:${dataDir}`, () => gate)
  const writer = enqueueWrite(`library-index:${dataDir}`, async () => {
    const index = await loadLibraryIndex(dataDir)
    index.records.manual = manualRecord(join(root, 'manual.txt'))
    await saveLibraryIndex(dataDir, index)
  })

  const remove = duplicateService(scan, dataDir, library)
  const deleting = remove({ bookId: duplicate.id })
  release()
  await Promise.all([blocker, writer, deleting])

  const index = await loadLibraryIndex(dataDir)
  assert.ok(index.records.manual)
  assert.equal(index.records[duplicate.id], undefined)
  assert.ok(index.records[canonical.id])
  await scan.dispose()
})

test('concurrent_delete_and_scan_keep_remaining_book_id', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'books')
  const dataDir = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'a.txt'), 'same duplicate content', 'utf8')
  await writeFile(join(library, 'b.txt'), 'same duplicate content', 'utf8')
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  const initial = await scan.books()
  const canonical = initial.find(book => !book.duplicateOf)!
  const duplicate = initial.find(book => book.duplicateOf)!

  const remove = duplicateService(scan, dataDir, library)
  const deleting = remove({ bookId: canonical.id })
  const stale = scan.books({ fresh: true })
  await Promise.all([deleting, stale])

  const after = await scan.books({ fresh: true })
  assert.equal(after.length, 1)
  assert.equal(after[0].path, duplicate.path)
  assert.equal(after[0].id, canonical.id)
  assert.equal(after[0].duplicateOf, undefined)
  await scan.dispose()
})

test('concurrent_duplicate_deletes_keep_one_record', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-index-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'books')
  const dataDir = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'a.txt'), 'same duplicate content', 'utf8')
  await writeFile(join(library, 'b.txt'), 'same duplicate content', 'utf8')
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  const initial = await scan.books()
  const canonical = initial.find(book => !book.duplicateOf)!
  const duplicate = initial.find(book => book.duplicateOf)!

  const remove = duplicateService(scan, dataDir, library)
  const results = await Promise.allSettled([
    remove({ bookId: canonical.id }),
    remove({ bookId: duplicate.id }),
  ])
  const fulfilled = results.filter(result => result.status === 'fulfilled')
  const rejected = results.filter(result => result.status === 'rejected')
  assert.equal(fulfilled.length, 1)
  assert.equal(rejected.length, 1)
  assert.ok(['book-not-found', 'not-duplicate'].includes((rejected[0] as PromiseRejectedResult).reason.code))

  const index = await loadLibraryIndex(dataDir)
  const records = Object.values(index.records)
  assert.equal(records.length, 1)
  assert.equal(records[0].bookId, canonical.id)
  await access(records[0].path)
  const after = await scan.books({ fresh: true })
  assert.equal(after.length, 1)
  assert.equal(after[0].id, canonical.id)
  assert.equal(after[0].path, records[0].path)
  assert.equal(after[0].duplicateOf, undefined)
  await scan.dispose()
})

test('legacy_sampled_collision_does_not_create_duplicates', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const existing = epubFixture()
  const newcomer = Buffer.from(existing)
  newcomer[SAMPLE_BYTES + 16] ^= 0xff
  const existingPath = join(library, 'existing.epub')
  const newcomerPath = join(library, 'newcomer.epub')
  await Promise.all([writeFile(existingPath, existing), writeFile(newcomerPath, newcomer)])
  await utimes(existingPath, new Date(1), new Date(1))
  await utimes(newcomerPath, new Date(2), new Date(2))
  const oldKey = legacySampledKey(existing)
  assert.equal(legacySampledKey(newcomer), oldKey)
  const index = emptyLibraryIndex()
  index.records.existing = { bookId: 'existing', contentKey: oldKey, path: existingPath, title: 'existing', format: 'epub', size: existing.length, mtimeMs: 1 }
  await saveLibraryIndex(dataDir, index)
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  const books = await scan.books()
  assert.ok(books.every(book => !book.duplicateOf))
  assert.notEqual(books.find(book => book.path === newcomerPath)!.id, 'existing')
  await scan.dispose()
})

test('legacy_path_migration_preserves_duplicate_without_primary_flip', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const content = epubFixture()
  const primaryPath = join(library, 'primary.epub')
  const copyPath = join(library, 'copy.epub')
  await Promise.all([writeFile(primaryPath, content), writeFile(copyPath, content)])
  await utimes(primaryPath, new Date(1), new Date(1))
  await utimes(copyPath, new Date(2), new Date(2))
  const oldKey = legacySampledKey(content)
  const index = emptyLibraryIndex()
  index.records.primary = { bookId: 'primary', contentKey: oldKey, path: primaryPath, title: 'primary', format: 'epub', size: content.length, mtimeMs: 1 }
  index.records.copy = { bookId: 'copy', contentKey: oldKey, path: copyPath, title: 'copy', format: 'epub', size: content.length, mtimeMs: 2, duplicateOf: 'primary' }
  await saveLibraryIndex(dataDir, index)
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  const books = await scan.books()
  const primary = books.find(book => book.path === primaryPath)!
  const copy = books.find(book => book.path === copyPath)!
  assert.equal(copy.duplicateOf, 'primary')
  assert.equal(primary.duplicateOf, undefined)
  await scan.dispose()
})

test('legacy_rename_reuses_book_id_without_duplicate_from_legacy_match', async t => {
  const { library, dataDir } = await libraryFixture(t)
  const content = epubFixture()
  const movedPath = join(library, 'moved.epub')
  await writeFile(movedPath, content)
  const index = emptyLibraryIndex()
  index.records.moved = {
    bookId: 'moved', contentKey: legacySampledKey(content), path: join(library, 'old.epub'), title: 'moved', format: 'epub', size: content.length, mtimeMs: 1, duplicateOf: 'other',
  }
  await saveLibraryIndex(dataDir, index)
  const scan = createLibraryScan({ dataDir, currentSettings: settingsFor(library) })
  const books = await scan.books()
  assert.equal(books[0].id, 'moved')
  assert.equal(books[0].duplicateOf, undefined)
  await scan.dispose()
})
