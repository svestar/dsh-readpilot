import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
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
