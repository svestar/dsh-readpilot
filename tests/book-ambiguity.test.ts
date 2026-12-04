import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createApp } from '../src/host/app.ts'
import { registerTools } from '../src/host/register-tools.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

test('ambiguous_book_keys_return_candidates', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'demo-two.txt'), '第一章 开始\n\n另一本书。', 'utf8')
  const registered = new Map<string, any>()
  const ctx = {
    ...fakeContext(),
    tools: {
      register(definition: any) {
        registered.set(definition.name, definition)
        return () => registered.delete(definition.name)
      },
    },
  }
  const app = createApp({ ctx, dataDir: data })
  const state = await app.api.configureLibrary({ path: library })
  const dispose = registerTools(ctx, app.modules)
  t.after(dispose)
  const api = app.api
  const demo = state.books.find(book => book.title === 'demo')!
  const two = state.books.find(book => book.title === 'demo-two')!

  const ambiguous = (error: any) => error.code === 'book-ambiguous'
  await assert.rejects(
    () => api.toolOpen({ book: 'dem' }),
    (error: any) => ambiguous(error) && error.message.includes(demo.id) && error.message.includes(two.id),
  )
  await assert.rejects(() => api.toolSearch({ book: 'dem', query: '第一章' }), ambiguous)
  await assert.rejects(() => api.toolNote({ action: 'list', book: 'dem' }), ambiguous)
  await assert.rejects(() => api.memoryTool({ action: 'read', book: 'dem' }), ambiguous)
  await assert.rejects(
    () => registered.get('reader_tag')!.execute({ book: 'dem', tags: ['x'] }),
    ambiguous,
  )
  await assert.rejects(
    () => registered.get('reader_status')!.execute({ book: 'dem', status: 'reading' }),
    ambiguous,
  )
  await assert.rejects(
    () => registered.get('reader_notes')!.execute({ action: 'index', book: 'dem' }),
    ambiguous,
  )
  await assert.rejects(
    () => registered.get('reader_notes')!.execute({ action: 'create', book: 'dem', title: 'x', body: 'y' }),
    ambiguous,
  )

  assert.equal((await api.toolOpen({ book: 'demo' })).bookId, demo.id)
  assert.equal((await api.toolOpen({ book: 'DEMO-TWO' })).bookId, two.id)
})

test('ambiguous_book_errors_follow_workspace_language', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'demo-two.txt'), '第一章 开始\n\n另一本书。', 'utf8')
  const api = createApp({ ctx: fakeContext(), dataDir: data }).api
  await api.configureLibrary({ path: library, locale: 'en' })

  const english = (error: any) => error.code === 'book-ambiguous' && /Book title is ambiguous/.test(error.message)
  await assert.rejects(() => api.memoryTool({ action: 'read', book: 'dem' }), english)
  await assert.rejects(() => api.toolNoteFiles({ action: 'index', book: 'dem' }), english)
  await assert.rejects(
    () => api.noteDraftCreate({ action: 'create', book: 'dem', title: 'x', body: 'y' }),
    english,
  )
})
