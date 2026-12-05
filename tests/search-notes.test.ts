import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { createSearch } from '../src/host/modules/search/service.ts'
import type { Book } from '../src/host/modules/library/book.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

async function setup(t: any, options: { author?: boolean } = {}) {
  const { library, data } = await makeLibrary(t)
  if (options.author) {
    await writeFile(
      join(library, 'authored.md'),
      '---\ntitle: 作者之书\nauthor: 刘慈欣\n---\n\n第一章 开始\n\n正文内容',
      'utf8',
    )
  }
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const book = state.books.find(item => item.title === 'demo')!
  await api.setBookTags({ bookId: book.id, tags: ['科幻', '长篇'] })
  const annotation = await api.toolNote({
    action: 'add',
    book: book.id,
    chapter: 'c001',
    quote: '给岁月以文明',
    note: '黑暗森林法则',
    color: 'yellow',
  })
  const longNote = await api.handleRpc('noteFiles', {
    action: 'create',
    bookId: book.id,
    title: '主题笔记',
    kind: 'topic',
    body: '黑暗森林与猜疑链',
  })
  return { api, bookId: book.id, bookTitle: book.title, noteId: annotation.note.id, longNote: longNote.value }
}

test('search_targets_annotations_and_long_notes', async t => {
  const { api, bookId, bookTitle, noteId } = await setup(t)
  const result = await api.search({
    bookId,
    query: '黑暗森林',
    targets: ['annotations', 'notes'],
    contextChars: 60,
  })

  assert.deepEqual(result.targets, ['annotations', 'notes'])
  assert.equal(result.matches.length, 2)
  const annotation = result.matches[0]
  assert.equal(annotation.kind, 'annotation')
  if (annotation.kind !== 'annotation') assert.fail('expected an annotation hit')
  assert.equal(annotation.noteId, noteId)
  assert.equal(annotation.chapterId, 'c001')
  assert.equal(annotation.chapterTitle, '第一章 开始')
  assert.equal(annotation.quote, '给岁月以文明')
  assert.equal(annotation.note, '黑暗森林法则')
  assert.match(annotation.snippet, /黑暗森林/)
  assert.equal(annotation.source.bookTitle, bookTitle)
  assert.equal(annotation.source.locator, `${bookId}:c001:0`)
  assert.match(annotation.jumpUrl ?? '', /[?&]chapter=c001/)

  const note = result.matches[1]
  assert.equal(note.kind, 'note')
  if (note.kind !== 'note') assert.fail('expected a long-note hit')
  assert.equal(note.noteId, (await api.handleRpc('noteFiles', { action: 'list', bookId })).value.notes[0].id)
  assert.equal(note.noteKind, 'topic')
  assert.equal(note.title, '主题笔记')
  assert.match(note.snippet, /猜疑链/)
  assert.match(note.path, /\.md$/)
})

test('search_annotations_match_quotes_notes_and_bookmarks', async t => {
  const { api, bookId } = await setup(t)
  await api.handleRpc('notes', {
    action: 'add',
    bookId,
    kind: 'bookmark',
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '',
    note: '关键转折',
  })

  const byQuote = await api.search({ bookId, query: '岁月', targets: ['annotations'] })
  assert.ok(byQuote.matches.some(hit => hit.kind === 'annotation' && hit.quote === '给岁月以文明'))

  const byBookmark = await api.search({ bookId, query: '关键转折', targets: ['annotations'] })
  const bookmark = byBookmark.matches.find(hit => hit.kind === 'annotation')
  assert.ok(bookmark)
  if (!bookmark || bookmark.kind !== 'annotation') assert.fail('expected a bookmark hit')
  assert.equal(bookmark.noteKind, 'bookmark')
  assert.equal(bookmark.note, '关键转折')
  assert.equal(bookmark.quote, '')
})

test('search_targets_metadata_fields', async t => {
  const { api, bookId } = await setup(t, { author: true })

  const byTitle = await api.search({ query: 'demo', targets: ['metadata'] })
  assert.ok(byTitle.matches.some(hit => hit.kind === 'metadata'
    && hit.bookId === bookId
    && hit.field === 'title'
    && hit.value === 'demo'))

  const byTag = await api.search({ query: '科幻', targets: ['metadata'] })
  assert.ok(byTag.matches.some(hit => hit.kind === 'metadata'
    && hit.bookId === bookId
    && hit.field === 'tag'
    && hit.value === '科幻'))

  const byAuthor = await api.search({ query: '刘慈欣', targets: ['metadata'] })
  const author = byAuthor.matches.find(hit => hit.kind === 'metadata' && hit.field === 'author')
  assert.ok(author)
  if (!author || author.kind !== 'metadata') assert.fail('expected an author hit')
  assert.equal(author.value, '刘慈欣')
  assert.equal(author.bookTitle, 'authored')
})

test('search_defaults_to_text_and_keeps_text_hits_only', async t => {
  const { api, bookId } = await setup(t)
  const result = await api.search({ bookId, query: '黑暗森林' })

  assert.deepEqual(result.targets, ['text'])
  assert.equal(result.offset, 0)
  assert.equal(result.matches.length, 0)
  const text = await api.search({ bookId, query: '测试文字' })
  assert.ok(text.matches.every(hit => hit.kind === 'text'))
})

test('search_supports_offset_and_truncation_for_annotations', async t => {
  const { api, bookId } = await setup(t)
  for (const quote of ['第一条', '第二条', '第三条']) {
    await api.toolNote({ action: 'add', book: bookId, chapter: 'c001', quote, note: '重复标记' })
  }

  const first = await api.search({ bookId, query: '重复标记', targets: ['annotations'], limit: 1, offset: 0 })
  const second = await api.search({ bookId, query: '重复标记', targets: ['annotations'], limit: 1, offset: 1 })
  const third = await api.search({ bookId, query: '重复标记', targets: ['annotations'], limit: 1, offset: 3 })

  assert.equal(first.matches.length, 1)
  assert.equal(first.truncated, true)
  assert.equal(second.matches.length, 1)
  assert.equal(second.truncated, true)
  assert.equal(third.matches.length, 0)
  assert.equal(third.truncated, false)
  const firstHit = first.matches[0]
  const secondHit = second.matches[0]
  assert.equal(firstHit.kind, 'annotation')
  assert.equal(secondHit.kind, 'annotation')
  if (firstHit.kind !== 'annotation' || secondHit.kind !== 'annotation') assert.fail('expected annotation hits')
  assert.notEqual(firstHit.noteId, secondHit.noteId)
})

test('search_chapter_scope_filters_annotations_and_skips_book_level_targets', async t => {
  const { api, bookId } = await setup(t)

  const inChapter = await api.search({ bookId, chapter: 'c001', query: '黑暗森林', targets: ['annotations'] })
  assert.equal(inChapter.matches.length, 1)
  assert.equal(inChapter.chapterId, 'c001')

  const otherChapter = await api.search({ bookId, chapter: 'c002', query: '黑暗森林', targets: ['annotations'] })
  assert.equal(otherChapter.matches.length, 0)

  const longNotes = await api.search({ bookId, chapter: 'c001', query: '黑暗森林', targets: ['notes'] })
  assert.equal(longNotes.matches.length, 0)
})

test('search_rejects_invalid_targets_and_offset', async t => {
  const { api } = await setup(t)
  await assert.rejects(
    () => api.search({ query: '测试', targets: ['bad'] }),
    (error: any) => error.code === 'invalid-search-target',
  )
  await assert.rejects(
    () => api.search({ query: '测试', targets: [] }),
    (error: any) => error.code === 'invalid-search-target',
  )
  await assert.rejects(
    () => api.search({ query: '测试', offset: -1 }),
    (error: any) => error.code === 'invalid-search-offset',
  )
})

test('search_local_targets_require_sources', async () => {
  const book: Book = {
    id: 'book-1',
    title: 'demo',
    path: 'demo.txt',
    format: 'txt',
    supported: true,
    size: 10,
    mtimeMs: 0,
    contentKey: 'key',
  }
  const search = createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed: async () => {
      throw new Error('unused')
    },
  })
  await assert.rejects(
    () => search({ bookId: book.id, query: '测试', targets: ['annotations'] }),
    (error: any) => error.code === 'search-source-unavailable',
  )
})

function bookOf(id: string, title = id): Book {
  return {
    id,
    title,
    path: `${id}.txt`,
    format: 'txt',
    supported: true,
    size: 10,
    mtimeMs: 0,
    contentKey: id,
  }
}

test('local_books_scanned_reports_actual_work', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'extra1.txt'), '第一章 开始\n\n内容一', 'utf8')
  await writeFile(join(library, 'extra2.txt'), '第一章 开始\n\n内容二', 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  for (const book of state.books.slice(0, 2)) {
    await api.toolNote({ action: 'add', book: book.id, chapter: 'c001', quote: '甲', note: '共同标记' })
  }

  const result = await api.search({ query: '共同标记', targets: ['annotations'], limit: 1 })
  assert.equal(result.matches.length, 1)
  assert.equal(result.localBooksScanned, 2)
  assert.equal(result.localBooksTotal, 3)
  assert.equal(result.localTruncated, true)
  assert.equal(result.truncated, true)
  assert.deepEqual(result.localSkipped, [])
})

test('local_search_reports_skipped_annotation_sources', async () => {
  const books = [bookOf('a'), bookOf('b')]
  const search = createSearch({
    resolveBook: async () => books[0],
    libraryBooks: async () => books,
    ensureParsed: async () => {
      throw new Error('unused')
    },
    local: {
      annotations: async bookId => {
        if (bookId === books[1].id) throw new Error('notes unreadable')
        return []
      },
      noteFiles: async () => ({
        list: async () => [],
        read: async () => {
          throw new Error('unused')
        },
      }),
      libraryMeta: async () => ({ tags: {}, status: {}, rating: {} }),
    },
  })

  const result = await search({ query: '测试', targets: ['annotations'] })
  assert.equal(result.matches.length, 0)
  assert.equal(result.localBooksScanned, 2)
  assert.deepEqual(result.localSkipped, [{
    bookId: books[1].id,
    bookTitle: books[1].title,
    reason: 'notes-read-failed',
  }])
})

test('local_search_reports_skipped_long_note_files', async () => {
  const book = bookOf('a')
  const search = createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed: async () => {
      throw new Error('unused')
    },
    local: {
      annotations: async () => [],
      noteFiles: async () => ({
        list: async () => [{
          id: 'note-1',
          kind: 'topic',
          title: '主题',
          bookId: book.id,
          fileName: '主题.md',
          path: 'notes/主题.md',
          size: 10,
          hash: 'hash',
          createdAt: 0,
          updatedAt: 0,
        }],
        read: async () => {
          throw new Error('note unreadable')
        },
      }),
      libraryMeta: async () => ({ tags: {}, status: {}, rating: {} }),
    },
  })

  const result = await search({ bookId: book.id, query: '测试', targets: ['notes'] })
  assert.equal(result.matches.length, 0)
  assert.deepEqual(result.localSkipped, [{
    bookId: book.id,
    bookTitle: book.title,
    reason: 'long-note-read-failed',
    noteId: 'note-1',
  }])
})

test('metadata_search_defers_author_parse_and_reports_parse_failures', async () => {
  const book = bookOf('a', 'demo')
  let parsed = 0
  const search = createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed: async () => {
      parsed += 1
      return { chapters: [], author: '' } as any
    },
    local: {
      annotations: async () => [],
      noteFiles: async () => ({
        list: async () => [],
        read: async () => {
          throw new Error('unused')
        },
      }),
      libraryMeta: async () => ({ tags: {}, status: {}, rating: {} }),
    },
  })

  const byTitle = await search({ bookId: book.id, query: 'demo', targets: ['metadata'] })
  assert.equal(byTitle.matches.length, 1)
  assert.equal(parsed, 0)

  const parsedBefore = parsed
  const missing = await search({ bookId: book.id, query: '缺少', targets: ['metadata'] })
  assert.equal(missing.matches.length, 0)
  assert.equal(parsed, parsedBefore + 1)

  const broken = createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed: async () => {
      throw new Error('parse failed')
    },
    local: {
      annotations: async () => [],
      noteFiles: async () => ({
        list: async () => [],
        read: async () => {
          throw new Error('unused')
        },
      }),
      libraryMeta: async () => ({ tags: {}, status: {}, rating: {} }),
    },
  })
  const failed = await broken({ bookId: book.id, query: '缺少', targets: ['metadata'] })
  assert.deepEqual(failed.localSkipped, [{
    bookId: book.id,
    bookTitle: book.title,
    reason: 'metadata-parse-failed',
  }])
})
