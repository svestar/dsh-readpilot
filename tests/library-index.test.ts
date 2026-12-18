import test from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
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

function duplicateService(scan: LibraryScan, dataDir: string, libraryDir: string) {
  return createDuplicateService({
    dataDir,
    books: options => scan.books(options),
    currentSettings: settingsFor(libraryDir),
    notes: async () => [],
    noteFiles: async () => [],
    progress: async () => ({}),
    sessions: async () => ({}),
    meta: async () => ({ tags: {}, status: {}, rating: {} }),
    invalidate: () => scan.invalidate(),
    state: async () => ({} as ReaderState),
  })
}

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
