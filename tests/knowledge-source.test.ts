import test from 'node:test'
import assert from 'node:assert/strict'
import { buildKnowledgeSource, parseLocator } from '../src/shared/contracts/location.ts'
import type { NoteRecord } from '../src/shared/contracts/notes.ts'
import type { Book } from '../src/host/modules/library/book.ts'
import { buildNoteSource } from '../src/host/modules/notes/source.ts'

const book: Book = {
  id: 'book-1',
  title: '演示书',
  path: 'demo.txt',
  format: 'txt',
  supported: true,
  size: 10,
  mtimeMs: 0,
  contentKey: 'key',
}

function note(overrides: Partial<NoteRecord> = {}): NoteRecord {
  return {
    id: 'note-1',
    bookId: book.id,
    kind: 'annotation',
    color: 'yellow',
    chapterId: 'c001',
    blockIndex: 1,
    offset: 1,
    quote: '原文',
    note: '',
    annotation: '',
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  }
}

test('knowledge_source_derives_a_locator_from_a_chapter_offset', () => {
  const source = buildKnowledgeSource({
    location: { bookId: book.id, chapterId: 'c001', blockIndex: 1, offset: 42 },
    bookTitle: book.title,
    chapterTitle: '第一章',
    quote: '原文',
    jumpUrl: 'https://dsh-readpilot.invalid/jump?book=book-1&chapter=c001&offset=42',
  })

  assert.equal(source.locator, 'book-1:c001:42')
  assert.deepEqual(parseLocator(source.locator!), { bookId: book.id, chapterId: 'c001', offset: 42 })
})

test('knowledge_source_omits_locator_and_blank_quote', () => {
  const source = buildKnowledgeSource({
    location: { bookId: book.id, chapterId: 'c001', blockIndex: 0 },
    bookTitle: book.title,
    quote: '   ',
  })

  assert.equal(source.locator, undefined)
  assert.equal(source.quote, undefined)
  assert.equal(source.chapterTitle, undefined)
})

test('note_source_maps_block_offsets_to_chapter_offsets', () => {
  const source = buildNoteSource(book, {
    id: 'c001',
    title: '第一章',
    blocks: [{ text: 'abc' }, { text: 'def' }],
  }, note())

  assert.deepEqual(source.location, { bookId: book.id, chapterId: 'c001', blockIndex: 1, offset: 6 })
  assert.equal(source.chapterTitle, '第一章')
  assert.equal(source.quote, '原文')
  assert.equal(source.locator, 'book-1:c001:6')
  assert.match(source.jumpUrl ?? '', /[?&]offset=6(?:&|$)/)
})

test('note_source_prefers_the_recorded_chapter_start', () => {
  const source = buildNoteSource(book, {
    id: 'c001',
    title: '第一章',
    blocks: [{ text: 'abc' }, { text: 'def' }],
  }, note({ start: 10, end: 12 }))

  assert.equal(source.location.offset, 10)
  assert.equal(source.locator, 'book-1:c001:10')
})

test('note_source_degrades_when_the_chapter_is_unknown', () => {
  const source = buildNoteSource(book, undefined, note())

  assert.deepEqual(source.location, { bookId: book.id, chapterId: 'c001', blockIndex: 1 })
  assert.equal(source.chapterTitle, undefined)
  assert.equal(source.locator, undefined)
  assert.match(source.jumpUrl ?? '', /chapter=c001/)
  assert.doesNotMatch(source.jumpUrl ?? '', /offset=/)
})
