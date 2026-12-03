import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { blockIndexAtOffset, blockRangeOf, nextBlockAtOffset } from '../src/host/modules/reading/block-offsets.ts'
import { createReaderApi } from '../src/host/app.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

const chapter = { blocks: [{ text: '第一段' }, { text: '第二段内容' }, { text: '第三段' }] }

test('block_range_maps_blocks_to_character_offsets', () => {
  assert.deepEqual(blockRangeOf(chapter, 0, 1), { start: 0, end: 10, blockStart: 0, blockEnd: 1 })
  assert.deepEqual(blockRangeOf(chapter, 2, 2), { start: 12, end: 15, blockStart: 2, blockEnd: 2 })
  assert.deepEqual(blockRangeOf(chapter, 1, 99), { start: 5, end: 15, blockStart: 1, blockEnd: 2 })
})

test('block_range_rejects_invalid_ranges', () => {
  assert.equal(blockRangeOf(chapter, -1, 1), null)
  assert.equal(blockRangeOf(chapter, 2, 1), null)
  assert.equal(blockRangeOf(chapter, 3, 3), null)
  assert.equal(blockRangeOf(chapter, 0.5, 1), null)
})

test('block_index_at_offset_handles_separators_and_bounds', () => {
  assert.equal(blockIndexAtOffset(chapter.blocks, 0), 0)
  assert.equal(blockIndexAtOffset(chapter.blocks, 3), 0)
  assert.equal(blockIndexAtOffset(chapter.blocks, 5), 1)
  assert.equal(blockIndexAtOffset(chapter.blocks, 11), 1)
  assert.equal(blockIndexAtOffset(chapter.blocks, 12), 2)
  assert.equal(blockIndexAtOffset(chapter.blocks, 15), 2)
})

test('next_block_advances_across_separator_gaps', () => {
  assert.equal(nextBlockAtOffset(chapter.blocks, 0), 0)
  assert.equal(nextBlockAtOffset(chapter.blocks, 3), 1)
  assert.equal(nextBlockAtOffset(chapter.blocks, 5), 1)
  assert.equal(nextBlockAtOffset(chapter.blocks, 10), 2)
  assert.equal(nextBlockAtOffset(chapter.blocks, 15), null)
})

test('reader_read_block_range_returns_locator_and_next_block', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(
    join(library, 'blocks.txt'),
    `第一章 开始\n\n第一段\n\n${'长'.repeat(300)}\n\n第三段`,
    'utf8',
  )
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books.find(book => book.title === 'blocks')!.id

  const read = await api.toolRead({ book: bookId, chapter: 'c001', blockStart: 0, blockEnd: 1 })
  assert.equal(read.text, `第一段\n\n${'长'.repeat(300)}`)
  assert.equal(read.offset, 0)
  assert.equal(read.locator, `${bookId}:c001:0`)
  assert.equal(read.blockStart, 0)
  assert.equal(read.blockEnd, 1)
  assert.equal(read.nextBlock, null)

  const clipped = await api.toolRead({ book: bookId, chapter: 'c001', blockStart: 0, blockEnd: 1, limit: 200 })
  assert.equal(clipped.text.length, 200)
  assert.equal(clipped.blockStart, 0)
  assert.equal(clipped.blockEnd, 1)
  assert.equal(clipped.range.end, 200)
  assert.equal(clipped.range.blockEnd, 1)
  assert.equal(clipped.nextBlock, 1)

  await assert.rejects(
    api.toolRead({ book: bookId, chapter: 'c001', offset: 0, blockStart: 0 }),
    (error: any) => error.code === 'invalid-read',
  )
  await assert.rejects(
    api.toolRead({ book: bookId, chapter: 'c001', blockStart: 99 }),
    (error: any) => error.code === 'block-not-found',
  )
})

test('reader_read_next_block_advances_when_the_limit_lands_on_a_separator', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(
    join(library, 'separator.txt'),
    `第一章 开始\n\n${'甲'.repeat(199)}\n\n${'长'.repeat(300)}`,
    'utf8',
  )
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books.find(book => book.title === 'separator')!.id

  const clipped = await api.toolRead({ book: bookId, chapter: 'c001', blockStart: 0, blockEnd: 1, limit: 200 })
  assert.equal(clipped.text.length, 200)
  assert.equal(clipped.nextOffset, 200)
  assert.equal(clipped.blockEnd, 0)
  assert.equal(clipped.nextBlock, 1)
  assert.equal(clipped.hasMore, true)
})
