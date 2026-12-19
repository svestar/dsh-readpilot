import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, truncate, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { contentKeyFor, legacyContentKeyFor, MAX_LEGACY_KEY_BYTES, scanLibrary, scanLibraryWithLegacyKeys, type Book } from '../src/host/modules/library/book.ts'
import { emptyLibraryIndex, loadLibraryIndex, reconcileBooks, saveLibraryIndex } from '../src/host/modules/library/index-store.ts'
import { buildBlankPdf, fakeContext, makeLibrary } from './support/api-helpers.ts'

async function tempDir(t: any): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-api-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}
const txtBook = (id: string, contentKey: string, mtimeMs: number): Book =>
  ({ id, title: id, path: `/${id}.txt`, format: 'txt', supported: true, size: 20, mtimeMs, contentKey })
function txtRecord(id: string, contentKey: string, mtimeMs: number, duplicateOf?: string) {
  return { bookId: id, contentKey, path: `/${id}.txt`, title: id, format: 'txt' as const, size: 20, mtimeMs, ...(duplicateOf ? { duplicateOf } : {}) }
}

test('library_search_stops_at_parse_budget', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  const large = join(library, 'large.txt')
  await writeFile(large, 'large', 'utf8')
  await truncate(large, 129 * 1024 * 1024)
  await utimes(large, new Date(0), new Date(0))
  await writeFile(join(library, 'recent.txt'), '第一章 开始\n\n唯一关键词 预算', 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  await api.configureLibrary({ path: library })

  const result = await api.search({ query: '唯一关键词', limit: 50 })
  assert.equal(result.booksTotal, 2)
  assert.equal(result.booksScanned, 1)
  assert.equal(result.matches.length, 1)
  assert.equal(result.truncated, true)
  assert.equal(result.unreadable, false)
})

test('rpc_envelope_dispatches', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const configured = await api.handleRpc('configure', { path: library })
  assert.equal(configured.ok, true)
  assert.equal(configured.value.books.length, 1)

  const state = await api.handleRpc('state', null)
  assert.equal(state.ok, true)
  assert.equal(state.value.settings.libraryDir, library)

  const unknown = await api.handleRpc('missing', null)
  assert.equal(unknown.ok, false)
  assert.equal(unknown.error?.code, 'unknown-endpoint')
})

test('open_scanned_pdf_returns_visual_only', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'scan.pdf'), buildBlankPdf())
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const opened = await api.open({ bookId: state.books[0].id })
  assert.equal(opened.supported, true)
  assert.equal(opened.scanOnly, true)
  assert.equal(opened.pageCount, 1)
  assert.equal(opened.toc[0].id, 'scan')
})

test('search_all_returns_all_matches', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  const text = `第一章 开始\n\n${'目标词 '.repeat(60)}`
  await writeFile(join(library, 'many.txt'), text, 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  const partial = await api.search({ bookId, query: '目标词', limit: 20 })
  assert.equal(partial.matches.length, 20)
  assert.equal(partial.truncated, true)
  const all = await api.search({ bookId, query: '目标词', limit: 0 })
  assert.equal(all.matches.length, 60)
  assert.equal(all.truncated, false)
})

test('library_search_reports_unreadable_books', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'good.txt'), '第一章 开始\n\n唯一关键词', 'utf8')
  await writeFile(join(library, 'broken.epub'), 'not an epub', 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const broken = state.books.find((book: any) => book.format === 'epub')!

  const result = await api.search({ query: '唯一关键词', limit: 50 })
  assert.equal(result.unreadable, true)
  assert.deepEqual(result.unreadableBooks, [{ bookId: broken.id, bookTitle: broken.title }])
})

test('open_and_search_use_library_title', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'library-title.md'), '---\ntitle: 元数据标题\nauthor: 作者\n---\n\n第一章 开始\n\n正文包含唯一词。', 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const book = state.books[0]
  assert.equal(book.title, 'library-title')
  const opened = await api.open({ bookId: book.id })
  assert.equal(opened.book.title, 'library-title')
  const found = await api.search({ query: '唯一词', limit: 10 })
  assert.equal(found.matches[0].bookTitle, 'library-title')
})

test('chapter_image_url_uses_content_key', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  const file = join(library, 'pic.md')
  const fixed = new Date('2020-01-01T00:00:00Z')
  await writeFile(file, '![图](cover.png)\n\n正文甲', 'utf8')
  await utimes(file, fixed, fixed)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const first = (await api.configureLibrary({ path: library })).books[0]
  const firstOpen = await api.open({ bookId: first.id })
  const firstChapter = await api.chapter({ bookId: first.id, chapterId: firstOpen.toc[0].id })
  assert.match(firstChapter.blocks[0].src!, new RegExp(`[?&]v=${encodeURIComponent(first.contentKey)}$`))

  await writeFile(file, '![图](cover.png)\n\n正文乙', 'utf8')
  await utimes(file, fixed, fixed)
  const rescaned = await api.rescan()
  const second = rescaned.books.find(book => book.id === first.id)!
  assert.equal(second.mtimeMs, first.mtimeMs, '替换保留时间戳')
  assert.notEqual(second.contentKey, first.contentKey)
  const opened = await api.open({ bookId: second.id })
  const chapter = await api.chapter({ bookId: second.id, chapterId: opened.toc[0].id })
  assert.match(chapter.blocks[0].src!, new RegExp(`[?&]v=${encodeURIComponent(second.contentKey)}$`))
  assert.match(chapter.blocks.map(block => block.text).join('\n'), /正文乙/)
})

test('text_content_key_hashes_full_content', async t => {
  const root = await tempDir(t)
  for (const format of ['txt', 'md'] as const) {
    const file = join(root, `book.${format}`)
    const content = Buffer.from(`${'H'.repeat(64 * 1024)}${'M'.repeat(16 * 1024)}${'T'.repeat(64 * 1024)}`, 'utf8')
    await writeFile(file, content)
    const full = await contentKeyFor(file, content.length, format)
    const legacy = await legacyContentKeyFor(file, content.length)
    assert.match(full, /^[0-9a-f]{64}$/)
    assert.notEqual(full, legacy, `${format} 全文哈希不同于旧采样键`)
    const changed = Buffer.from(content)
    changed[64 * 1024 + 16] ^= 0xff
    await writeFile(file, changed)
    assert.notEqual(await contentKeyFor(file, changed.length, format), full, '中间字节变化也改变指纹')
    assert.equal(await legacyContentKeyFor(file, changed.length), legacy, '旧采样只看首尾')
  }
})

test('legacy_text_index_record_keeps_book_id_after_rename', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  const content = Buffer.from(`${'H'.repeat(64 * 1024)}${'M'.repeat(16 * 1024)}${'T'.repeat(64 * 1024)}`, 'utf8')
  const file = join(library, 'renamed.txt')
  await writeFile(file, content)
  const legacyKey = await legacyContentKeyFor(file, content.length)
  const index = emptyLibraryIndex()
  index.records.legacytext = {
    bookId: 'legacytext', contentKey: legacyKey, path: join(library, 'old.txt'), title: 'old', format: 'txt', size: content.length, mtimeMs: 1,
  }
  await saveLibraryIndex(data, index)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const fullKey = await contentKeyFor(file, content.length, 'txt')
  assert.notEqual(fullKey, legacyKey)
  assert.equal(state.books[0].id, 'legacytext')
  assert.equal(state.books[0].contentKey, fullKey)
})

test('large_markdown_middle_change_rebuilds_cache_and_search', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  const file = join(library, 'large.md')
  const makeText = (token: string) => `# 第一章\n\n${'a'.repeat(70_000)}${token}${'b'.repeat(70_000)}\n`
  const fixed = new Date('2020-01-01T00:00:00Z')
  await writeFile(file, makeText('oldtoken'), 'utf8')
  await utimes(file, fixed, fixed)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const first = (await api.configureLibrary({ path: library })).books[0]
  const openedFirst = await api.open({ bookId: first.id })
  const firstChapter = await api.chapter({ bookId: first.id, chapterId: openedFirst.toc[0].id })
  assert.match(firstChapter.blocks.map(block => block.text).join('\n'), /oldtoken/)
  assert.equal((await api.search({ query: 'oldtoken', limit: 10 })).matches.length, 1)

  await writeFile(file, makeText('newtoken'), 'utf8')
  await utimes(file, fixed, fixed)
  const second = (await api.rescan()).books.find(book => book.id === first.id)!
  assert.equal(second.mtimeMs, first.mtimeMs)
  assert.equal(second.size, first.size)
  assert.notEqual(second.contentKey, first.contentKey)
  const openedSecond = await api.open({ bookId: second.id })
  const chapter = await api.chapter({ bookId: second.id, chapterId: openedSecond.toc[0].id })
  const chapterText = chapter.blocks.map(block => block.text).join('\n')
  assert.match(chapterText, /newtoken/)
  assert.doesNotMatch(chapterText, /oldtoken/)
  assert.equal((await api.search({ query: 'oldtoken', limit: 10 })).matches.length, 0)
  assert.equal((await api.search({ query: 'newtoken', limit: 10 })).matches.length, 1)
})

function textVariant(marker: string): Buffer {
  return Buffer.from(`${'H'.repeat(64 * 1024)}${'M'.repeat(8 * 1024)}${marker}${'T'.repeat(64 * 1024)}`, 'utf8')
}

test('legacy_primary_rename_with_copy_in_place_keeps_roles', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  const content = textVariant('A')
  const primaryPath = join(library, 'renamed.txt')
  const copyPath = join(library, 'copy.txt')
  await writeFile(primaryPath, content)
  await writeFile(copyPath, content)
  const primaryDate = new Date(1)
  const copyDate = new Date(2)
  await utimes(primaryPath, primaryDate, primaryDate)
  await utimes(copyPath, copyDate, copyDate)
  const legacyKey = await legacyContentKeyFor(copyPath, content.length)
  const index = emptyLibraryIndex()
  index.records.primary = {
    bookId: 'primary', contentKey: legacyKey, path: join(library, 'old-primary.txt'), title: 'old primary', format: 'txt', size: content.length, mtimeMs: 1,
  }
  index.records.copy = {
    bookId: 'copy', contentKey: legacyKey, path: copyPath, title: 'copy', format: 'txt', size: content.length, mtimeMs: 2, duplicateOf: 'primary',
  }
  await saveLibraryIndex(data, index)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const primary = state.books.find(book => book.id === 'primary')!
  const copy = state.books.find(book => book.id === 'copy')!
  assert.equal(primary.path, primaryPath)
  assert.equal(primary.duplicateOf, undefined)
  assert.equal(copy.path, copyPath)
  assert.equal(copy.duplicateOf, 'primary')
  const saved = await loadLibraryIndex(data)
  const fullKey = await contentKeyFor(primaryPath, content.length, 'txt')
  assert.equal(saved.records.primary.contentKey, fullKey)
  assert.equal(saved.records.primary.path, primaryPath)
  assert.equal(saved.records.primary.duplicateOf, undefined)
  assert.equal(saved.records.copy.contentKey, fullKey)
  assert.equal(saved.records.copy.duplicateOf, 'primary')
  const afterDelete = await api.deleteDuplicate({ bookId: 'copy' })
  assert.deepEqual(afterDelete.books.map(book => book.id), ['primary'])
  assert.equal(afterDelete.books[0].path, primaryPath)
  assert.equal(afterDelete.books[0].duplicateOf, undefined)
})

test('replaced_primary_content_clears_dependent_duplicate', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  const content = textVariant('A')
  const replacement = textVariant('B')
  await writeFile(join(library, 'a.txt'), content)
  await writeFile(join(library, 'b.txt'), content)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const first = await api.configureLibrary({ path: library })
  const primary = first.books.find(book => !book.duplicateOf)!
  const duplicate = first.books.find(book => book.duplicateOf)!
  const oldContentKey = duplicate.contentKey
  await writeFile(primary.path, replacement)
  const after = await api.rescan()
  const replaced = after.books.find(book => book.id === primary.id)!
  const oldCopy = after.books.find(book => book.id === duplicate.id)!
  assert.notEqual(replaced.contentKey, oldContentKey)
  assert.equal(replaced.duplicateOf, undefined)
  assert.equal(oldCopy.duplicateOf, undefined)
  const saved = await loadLibraryIndex(data)
  assert.equal(saved.records[primary.id].duplicateOf, undefined)
  assert.equal(saved.records[duplicate.id].duplicateOf, undefined)
  await writeFile(join(library, 'c.txt'), replacement)
  const again = await api.rescan()
  const group = again.books.filter(book => book.contentKey === replaced.contentKey)
  assert.equal(group.length, 2)
  assert.equal(group.filter(book => !book.duplicateOf).length, 1)
  assert.equal(group.filter(book => book.duplicateOf).length, 1)
})

test('legacy_text_rename_to_markdown_keeps_book_id', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  const data = join(root, 'data')
  await Promise.all([mkdir(library, { recursive: true }), mkdir(data, { recursive: true })])
  const content = textVariant('F')
  const file = join(library, 'renamed.md')
  await writeFile(file, content)
  const legacyKey = await legacyContentKeyFor(file, content.length)
  const fullKey = await contentKeyFor(file, content.length, 'md')
  assert.notEqual(fullKey, legacyKey)
  const index = emptyLibraryIndex()
  index.records.legacyrename = {
    bookId: 'legacyrename', contentKey: legacyKey, path: join(library, 'old.txt'), title: 'old', format: 'txt', size: content.length, mtimeMs: 1,
  }
  await saveLibraryIndex(data, index)
  await writeFile(join(data, 'progress.json'), JSON.stringify({ legacyrename: { chapterId: 'c001', percent: 42 } }))
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  assert.equal(state.books[0].id, 'legacyrename')
  assert.equal(state.books[0].contentKey, fullKey)
  assert.equal(state.books[0].format, 'md')
  assert.equal(state.progress.legacyrename.percent, 42)
  const saved = await loadLibraryIndex(data)
  assert.equal(saved.records.legacyrename.path, file)
  assert.equal(saved.records.legacyrename.format, 'md')
  assert.equal(saved.records.legacyrename.contentKey, fullKey)
})

test('unscanned_legacy_duplicate_keeps_relation_until_rescan', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  await mkdir(library, { recursive: true })
  const content = textVariant('A')
  const primaryPath = join(library, 'primary.txt')
  const copyPath = join(library, 'copy.txt')
  await Promise.all([writeFile(primaryPath, content), writeFile(copyPath, content)])
  const legacyKey = await legacyContentKeyFor(primaryPath, content.length)
  const index = emptyLibraryIndex()
  index.records.primary = { bookId: 'primary', contentKey: legacyKey, path: primaryPath, title: 'primary', format: 'txt', size: content.length, mtimeMs: 1 }
  index.records.copy = { bookId: 'copy', contentKey: legacyKey, path: copyPath, title: 'copy', format: 'txt', size: content.length, mtimeMs: 2, duplicateOf: 'primary' }
  const scanned = await scanLibrary(library)
  const primaryBook = scanned.find(book => book.path === primaryPath)!
  const copyBook = scanned.find(book => book.path === copyPath)!
  const round1 = reconcileBooks([primaryBook], index)
  assert.equal(round1[0].id, 'primary')
  assert.equal(round1[0].duplicateOf, undefined)
  assert.equal(index.records.copy.duplicateOf, 'primary', '未扫描的旧键副本保留关系')
  const round2 = reconcileBooks([primaryBook, copyBook], index)
  assert.equal(round2.find(book => book.id === 'primary')?.duplicateOf, undefined)
  assert.equal(round2.find(book => book.id === 'copy')?.duplicateOf, 'primary')
  await writeFile(primaryPath, textVariant('B'))
  const round3 = reconcileBooks(await scanLibrary(library), index)
  assert.equal(round3.find(book => book.id === 'copy')?.duplicateOf, undefined, '内容确认变化后清除失效关系')
  assert.equal(index.records.copy.duplicateOf, undefined)
})

test('unscanned_side_keeps_duplicate_relation_both_directions', () => {
  const index = emptyLibraryIndex()
  index.records.primary = txtRecord('primary', 'old', 1)
  index.records.copy = txtRecord('copy', 'old', 2, 'primary')
  const primary = txtBook('primary', 'new', 1)
  const copy = txtBook('copy', 'new', 2)
  const onlyPrimary = reconcileBooks([primary], index)
  assert.equal(onlyPrimary[0].duplicateOf, undefined)
  assert.equal(index.records.copy.duplicateOf, 'primary', '只扫描主时保留未扫描副本关系')
  const onlyCopy = reconcileBooks([copy], index)
  assert.equal(onlyCopy[0].duplicateOf, 'primary', '只扫描副本时保留未扫描主关系')
  const both = reconcileBooks([copy, primary], index)
  assert.equal(both.find(item => item.id === 'primary')?.duplicateOf, undefined)
  assert.equal(both.find(item => item.id === 'copy')?.duplicateOf, 'primary', '副本 mtime 更新不翻转主副')
})

test('scanned_content_change_clears_duplicate_relation', () => {
  const index = emptyLibraryIndex()
  index.records.primary = txtRecord('primary', 'old', 1)
  index.records.copy = txtRecord('copy', 'old', 2, 'primary')
  const both = reconcileBooks([txtBook('copy', 'new-copy', 2), txtBook('primary', 'new-primary', 1)], index)
  assert.ok(both.every(book => !book.duplicateOf))
  assert.equal(index.records.copy.duplicateOf, undefined)
})

test('legacy_key_skipped_for_oversized_file', async t => {
  const root = await tempDir(t)
  const library = join(root, 'books')
  await mkdir(library, { recursive: true })
  const file = join(library, 'big.txt')
  await writeFile(file, 'x', 'utf8')
  await truncate(file, MAX_LEGACY_KEY_BYTES + 1)
  const snapshot = await scanLibraryWithLegacyKeys(library, {
    legacyIndex: [{ path: join(library, 'old.txt'), contentKey: 'legacy-key', format: 'txt' }],
  })
  assert.equal(snapshot.legacyKeys.has(file), false)
  assert.deepEqual(snapshot.legacyKeysSkipped, [file])
  assert.equal(snapshot.books.length, 1)
  assert.notEqual(snapshot.books[0].id, 'legacy-key')
  assert.match(snapshot.books[0].contentKey, /^[0-9a-f]{64}$/)
})
