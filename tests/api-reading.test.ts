import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, truncate, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { buildBlankPdf, fakeContext, makeLibrary } from './support/api-helpers.ts'
test('library_search_stops_at_parse_budget', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-api-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  t.after(() => rm(root, { recursive: true, force: true }))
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
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-api-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'scan.pdf'), buildBlankPdf())
  t.after(() => rm(root, { recursive: true, force: true }))
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const opened = await api.open({ bookId: state.books[0].id })
  assert.equal(opened.supported, true)
  assert.equal(opened.scanOnly, true)
  assert.equal(opened.pageCount, 1)
  assert.equal(opened.toc[0].id, 'scan')
})

test('search_all_returns_all_matches', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-api-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  const text = `第一章 开始\n\n${'目标词 '.repeat(60)}`
  await writeFile(join(library, 'many.txt'), text, 'utf8')
  t.after(() => rm(root, { recursive: true, force: true }))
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
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-api-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  t.after(() => rm(root, { recursive: true, force: true }))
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
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-api-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  await writeFile(join(library, 'library-title.md'), '---\ntitle: 元数据标题\nauthor: 作者\n---\n\n第一章 开始\n\n正文包含唯一词。', 'utf8')
  t.after(() => rm(root, { recursive: true, force: true }))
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
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-api-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  t.after(() => rm(root, { recursive: true, force: true }))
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
