import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

const content = `第一章 开始\n\n你好，世界。\n\n第二章 继续\n\n你好世界。`

test('search_supports_chapter_scope_context_and_normalization', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'scope.txt'), content, 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books.find(book => book.title === 'scope')!.id

  const literal = await api.search({ bookId, query: '你好世界' })
  assert.equal(literal.matches.length, 1)
  const literalHit = literal.matches[0]
  assert.equal(literalHit.kind, 'text')
  if (literalHit.kind !== 'text') assert.fail('expected a text hit')
  assert.equal(literalHit.chapterId, 'c002')
  assert.equal(literal.normalized, false)
  assert.equal(literal.scope, 'book')
  assert.equal(literal.provider, 'literal')

  const normalized = await api.search({ bookId, query: '你好世界', normalized: true, contextChars: 0 })
  assert.equal(normalized.matches.length, 2)
  const first = normalized.matches[0]
  const second = normalized.matches[1]
  assert.equal(first.kind, 'text')
  assert.equal(second.kind, 'text')
  if (first.kind !== 'text' || second.kind !== 'text') assert.fail('expected text hits')
  assert.equal(first.source.quote, '你好，世界')
  assert.equal(first.snippet, '你好，世界')
  assert.equal(second.source.quote, '你好世界')

  const chapter = await api.search({
    bookId,
    query: '你好世界',
    chapter: '第二章 继续',
    normalized: true,
  })
  assert.equal(chapter.matches.length, 1)
  assert.equal(chapter.chapterId, 'c002')
  assert.equal(chapter.scope, 'book')

  await assert.rejects(
    () => api.search({ bookId, query: '你好', scope: 'library' }),
    (error: any) => error.code === 'invalid-search-scope',
  )
  await assert.rejects(
    () => api.search({ query: '你好', chapter: 'c002' }),
    (error: any) => error.code === 'invalid-search-scope',
  )
  await assert.rejects(
    () => api.search({ query: '你好', scope: 'book' }),
    (error: any) => error.code === 'invalid-search-scope',
  )
  await assert.rejects(
    () => api.search({ bookId, query: '，，', normalized: true }),
    (error: any) => error.code === 'invalid-query',
  )

  const opened = await api.toolOpen({ book: 'scope' })
  assert.equal(opened.tocTotal, 2)
})

test('search_rejects_unknown_mode_before_reading_indexes', async t => {
  const { data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  await assert.rejects(() => api.search({ query: '目标', targets: ['text'], mode: 'custom' as any }),
    (error: any) => error.code === 'invalid-search-mode')
})
