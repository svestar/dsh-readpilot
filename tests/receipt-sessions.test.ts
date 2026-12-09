import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/host/app.ts'
import { registerTools } from '../src/host/register-tools.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

test('tool_receipts_record_the_agent_session', async t => {
  const { library, data } = await makeLibrary(t)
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
  const book = state.books[0].title
  registerTools(ctx as any, app.modules)

  const quote = '这是第一章的测试文字。'
  const sessionA = { agent: { session: { id: 'session-a' } } }
  const sessionB = { agent: { session: { id: 'session-b' } } }
  const noted = await registered.get('reader_note')!.execute(
    { action: 'add', book, chapter: 'c001', quote, note: '会话 A' },
    sessionA,
  )
  assert.equal(noted.receipt.sessionId, 'session-a')
  const bookmarked = await registered.get('reader_bookmark')!.execute(
    { book, chapter: 'c001', label: '会话 B' },
    sessionB,
  )
  assert.equal(bookmarked.receipt.sessionId, 'session-b')
  const plain = await registered.get('reader_note')!.execute(
    { action: 'add', book, chapter: 'c001', quote, note: '无会话' },
  )
  assert.equal(plain.receipt.sessionId, undefined)

  await registered.get('reader_mark')!.execute({ book, chapter: 'c001', quote, note: '标记' }, sessionB)
  await registered.get('reader_tag')!.execute({ book, tags: ['sci-fi'] }, sessionA)
  await registered.get('reader_status')!.execute({ book, status: 'reading' }, sessionA)
  const receipts = (await app.api.readerReceipts({ action: 'list', bookId: state.books[0].id })).receipts
  const sessionOf = (type: string) => receipts
    .filter((receipt: any) => receipt.type === type)
    .map((receipt: any) => receipt.sessionId ?? 'none')
  assert.deepEqual(sessionOf('annotation.add').sort(), ['none', 'session-a', 'session-b'])
  assert.deepEqual(sessionOf('tag.update'), ['session-a'])
  assert.deepEqual(sessionOf('status.update'), ['session-a'])
})
