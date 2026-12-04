import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

test('ambiguous_book_keys_return_candidates', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'demo-two.txt'), '第一章 开始\n\n另一本书。', 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const demo = state.books.find(book => book.title === 'demo')!
  const two = state.books.find(book => book.title === 'demo-two')!

  await assert.rejects(
    () => api.toolOpen({ book: 'dem' }),
    (error: any) => error.code === 'book-ambiguous'
      && error.message.includes(demo.id)
      && error.message.includes(two.id),
  )
  await assert.rejects(
    () => api.toolSearch({ book: 'dem', query: '第一章' }),
    (error: any) => error.code === 'book-ambiguous',
  )
  await assert.rejects(
    () => api.toolNote({ action: 'list', book: 'dem' }),
    (error: any) => error.code === 'book-ambiguous',
  )
  await assert.rejects(
    () => api.memoryTool({ action: 'read', book: 'dem' }),
    (error: any) => error.code === 'book-ambiguous',
  )

  assert.equal((await api.toolOpen({ book: 'demo' })).bookId, demo.id)
  assert.equal((await api.toolOpen({ book: 'DEMO-TWO' })).bookId, two.id)
})
