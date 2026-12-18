import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { blockOffsets } from '../src/host/modules/reading/block-offsets.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

async function setup(t: any) {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'locator.txt'), '第一章 开始\n\n第一段内容\n\n第二段内容', 'utf8')
  await writeFile(join(library, 'other.txt'), '第一章 另一本\n\n另一本的正文', 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books.find(book => book.title === 'locator')!.id
  const otherId = state.books.find(book => book.title === 'other')!.id
  const read = await api.toolRead({ book: bookId, chapter: 'c001', blockStart: 1, blockEnd: 1 })
  return { api, bookId, otherId, locator: read.locator }
}

test('reader_note_consumes_a_locator', async t => {
  const { api, bookId, locator } = await setup(t)
  const created = await api.toolNote({ action: 'add', locator, quote: '第二段内容' })
  assert.equal(created.bookId, bookId)
  assert.equal(created.note.chapterId, 'c001')
  assert.equal(created.note.blockIndex, 1)
  assert.equal(created.note.offset, 0)
})

test('reader_note_rejects_locator_conflicts', async t => {
  const { api, bookId, otherId, locator } = await setup(t)
  await assert.rejects(
    api.toolNote({ action: 'add', locator, book: otherId, quote: '第二段内容' }),
    (error: any) => error.code === 'invalid-note',
  )
  await assert.rejects(
    api.toolNote({ action: 'add', locator, chapter: 'c002', quote: '第二段内容' }),
    (error: any) => error.code === 'invalid-note',
  )
  await assert.rejects(
    api.toolNote({ action: 'add', locator: 'bad', quote: '第二段内容' }),
    (error: any) => error.code === 'invalid-note',
  )
  await assert.rejects(
    api.toolNote({ action: 'add', locator: `${bookId}:c999:0`, quote: '第二段内容' }),
    (error: any) => error.code === 'chapter-not-found',
  )
  await assert.rejects(
    api.toolNote({ action: 'add', locator: `${bookId}:c001:9999`, quote: '第二段内容' }),
    (error: any) => error.code === 'invalid-note',
  )
  await assert.rejects(
    api.toolNote({ action: 'list', locator }),
    (error: any) => error.code === 'invalid-note',
  )
})

test('reader_note_returns_a_knowledge_source', async t => {
  const { api, bookId, locator } = await setup(t)
  const created = await api.toolNote({ action: 'add', locator, quote: '第二段内容' })

  assert.equal(created.source.location.bookId, bookId)
  assert.equal(created.source.location.chapterId, 'c001')
  assert.equal(created.source.location.blockIndex, 1)
  assert.equal(created.source.location.offset, Number(locator.split(':')[2]))
  assert.equal(created.source.bookTitle, created.bookTitle)
  assert.equal(created.source.chapterTitle, created.chapterTitle)
  assert.equal(created.source.quote, '第二段内容')
  assert.equal(created.source.locator, locator)

  const listed = await api.toolNote({ action: 'list', book: bookId })
  assert.deepEqual(listed.notes[0].source, created.source)

  const updated = await api.toolNote({ action: 'update', book: bookId, noteId: created.note.id, note: '新想法' })
  assert.equal(updated.source.locator, locator)
})

test('reader_read_source_locator_can_be_reused_for_a_note', async t => {
  const { api, bookId } = await setup(t)
  const read = await api.toolRead({ book: bookId, chapter: 'c001', blockStart: 1, blockEnd: 1 })
  assert.equal(read.source.locator, read.locator)
  const created = await api.toolNote({ action: 'add', locator: read.source.locator, quote: '第二段内容' })
  assert.equal(created.note.chapterId, 'c001')
})

test('reader_note_rejects_out_of_range_block_and_offset', async t => {
  const { api, bookId } = await setup(t)
  const chapter = await api.chapter({ bookId, chapterId: 'c001' })
  const blocks = chapter.blocks
  const last = blocks.length - 1

  const invalid = [
    { blockIndex: blocks.length },
    { blockIndex: -1 },
    { blockIndex: 1.5 },
    { blockIndex: last, offset: blocks[last].text.length + 1 },
    { blockIndex: last, offset: -1 },
  ]
  for (const position of invalid) {
    await assert.rejects(
      () => api.toolNote({ action: 'add', book: bookId, chapter: 'c001', quote: '引用', ...position }),
      (error: any) => error.code === 'invalid-note',
    )
  }

  const created = await api.toolNote({
    action: 'add',
    book: bookId,
    chapter: 'c001',
    blockIndex: last,
    offset: blocks[last].text.length,
    quote: '引用',
  })
  assert.equal(created.note.blockIndex, last)
  assert.equal(created.note.offset, blocks[last].text.length)
})

test('reader_note_offset_without_block_index_uses_chapter_offset', async t => {
  const { api, bookId } = await setup(t)
  const chapter = await api.chapter({ bookId, chapterId: 'c001' })
  const blocks = chapter.blocks
  const offset = blockOffsets(blocks)[1] + 2

  const created = await api.toolNote({
    action: 'add',
    book: bookId,
    chapter: 'c001',
    offset,
    quote: '引用',
  })
  assert.equal(created.note.blockIndex, 1)
  assert.equal(created.note.offset, 2)

  for (const invalid of [-1, 1.5, 9999]) {
    await assert.rejects(
      () => api.toolNote({ action: 'add', book: bookId, chapter: 'c001', offset: invalid, quote: '引用' }),
      (error: any) => error.code === 'invalid-note',
    )
  }

  const inBlock = await api.toolNote({
    action: 'add',
    book: bookId,
    chapter: 'c001',
    blockIndex: 1,
    offset: 2,
    quote: '引用',
  })
  assert.equal(inBlock.note.blockIndex, 1)
  assert.equal(inBlock.note.offset, 2)
})

test('reader_bookmark_rejects_invalid_chapter_offset', async t => {
  const { api, bookId } = await setup(t)
  for (const invalid of [-1, 1.5, 9999, '2']) {
    await assert.rejects(
      () => api.toolNote({
        action: 'add',
        kind: 'bookmark',
        book: bookId,
        chapter: 'c001',
        chapterOffset: invalid,
        note: '书签',
      }),
      (error: any) => error.code === 'invalid-note',
    )
  }

  const defaulted = await api.toolNote({
    action: 'add',
    kind: 'bookmark',
    book: bookId,
    chapter: 'c001',
    note: '书签',
  })
  assert.equal(defaulted.note.blockIndex, 0)
  assert.equal(defaulted.note.offset, 0)

  const chapter = await api.chapter({ bookId, chapterId: 'c001' })
  const valid = await api.toolNote({
    action: 'add',
    kind: 'bookmark',
    book: bookId,
    chapter: 'c001',
    chapterOffset: blockOffsets(chapter.blocks)[1],
    note: '书签',
  })
  assert.equal(valid.note.blockIndex, 1)
  assert.equal(valid.note.offset, 0)
})

test('locator_offset_in_a_block_separator_clamps_to_previous_block', async t => {
  const { api, bookId } = await setup(t)
  const chapter = await api.chapter({ bookId, chapterId: 'c001' })
  const blocks = chapter.blocks
  const separatorOffset = blockOffsets(blocks)[1] + blocks[1].text.length
  const created = await api.toolNote({
    action: 'add',
    locator: `${bookId}:c001:${separatorOffset}`,
    quote: '第二段内容',
  })
  assert.equal(created.note.blockIndex, 1)
  assert.equal(created.note.offset, blocks[1].text.length)
})
