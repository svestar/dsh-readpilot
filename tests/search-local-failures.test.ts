import test from 'node:test'
import assert from 'node:assert/strict'
import { createSearch } from '../src/host/modules/search/service.ts'
import type { Book } from '../src/host/modules/library/book.ts'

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

function emptyNoteFiles() {
  return {
    list: async () => [],
    read: async () => {
      throw new Error('unused')
    },
  }
}

test('annotations_report_source_parse_failures', async () => {
  const book = bookOf('a', 'demo')
  const note = {
    id: 'note-1',
    bookId: book.id,
    kind: 'annotation' as const,
    color: 'yellow' as const,
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '原文',
    note: '命中词',
    annotation: '',
    createdAt: 0,
    updatedAt: 0,
  }
  const search = createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed: async () => {
      throw new Error('parse failed')
    },
    local: {
      annotations: async () => [note],
      noteFiles: async () => emptyNoteFiles(),
      libraryMeta: async () => ({ tags: {}, status: {}, rating: {} }),
    },
  })

  const result = await search({ bookId: book.id, query: '命中词', targets: ['annotations'] })
  assert.equal(result.matches.length, 1)
  const hit = result.matches[0]
  assert.equal(hit.kind, 'annotation')
  if (hit.kind !== 'annotation') assert.fail('expected an annotation hit')
  assert.equal(hit.noteId, 'note-1')
  assert.equal(hit.source.locator, undefined)
  assert.deepEqual(result.localSkipped, [{
    bookId: book.id,
    bookTitle: book.title,
    reason: 'annotation-source-parse-failed',
    noteId: 'note-1',
  }])
})

test('metadata_continues_when_library_meta_fails', async () => {
  const book = bookOf('a', 'demo')
  let parsed = 0
  const search = createSearch({
    resolveBook: async () => book,
    libraryBooks: async () => [book],
    ensureParsed: async () => {
      parsed += 1
      return { chapters: [], author: '刘慈欣' } as any
    },
    local: {
      annotations: async () => [],
      noteFiles: async () => emptyNoteFiles(),
      libraryMeta: async () => {
        throw new Error('library meta unreadable')
      },
    },
  })

  const byTitle = await search({ bookId: book.id, query: 'demo', targets: ['metadata'] })
  assert.equal(byTitle.matches.length, 1)
  assert.equal(byTitle.localBooksScanned, 1)
  assert.deepEqual(byTitle.localSkipped, [{
    bookId: book.id,
    bookTitle: book.title,
    reason: 'library-meta-read-failed',
  }])
  assert.equal(parsed, 0)

  const byAuthor = await search({ bookId: book.id, query: '刘慈欣', targets: ['metadata'] })
  assert.equal(byAuthor.matches.length, 1)
  assert.equal(parsed, 1)
  const hit = byAuthor.matches[0]
  assert.equal(hit.kind, 'metadata')
  if (hit.kind !== 'metadata') assert.fail('expected a metadata hit')
  assert.equal(hit.field, 'author')
  assert.deepEqual(byAuthor.localSkipped, [{
    bookId: book.id,
    bookTitle: book.title,
    reason: 'library-meta-read-failed',
  }])
})
