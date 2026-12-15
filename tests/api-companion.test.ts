import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createReaderApi, normalizeReadingView } from '../src/host/app.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'
test('companion_policy_sets_read_only_once', async t => {
  const { data } = await makeLibrary(t)
  const appended: Array<{ type: string; value: any }> = []
  let current: string | undefined
  const session = {
    append(type: string, value: any) {
      appended.push({ type, value })
      current = value.mode
    },
  }
  const ctx = {
    get(name: string) {
      if (name === 'sessions') return { get: (id: string) => id === 's1' ? session : undefined }
      if (name === 'sandboxPolicy') return { overrideOf: () => current }
      return undefined
    },
  }
  const api = createReaderApi({ ctx, dataDir: data })

  const first = await api.setCompanionPolicy({ sessionId: 's1' })
  assert.equal(first.applied, true)
  assert.deepEqual(appended, [{ type: 'sandbox/mode', value: { mode: 'read-only' } }])

  const second = await api.setCompanionPolicy({ sessionId: 's1' })
  assert.equal(second.applied, false)
  assert.equal(appended.length, 1)

  const missing = await api.setCompanionPolicy({ sessionId: 's2' })
  assert.equal(missing.mode, null)
})

test('companion_policy_prefers_permission_preset', async t => {
  const { data } = await makeLibrary(t)
  const calls: Array<{ session: any; preset: string }> = []
  const session = {
    append() {
      throw new Error('raw sandbox append should not run when the preset service is available')
    },
  }
  const ctx = {
    get(name: string) {
      if (name === 'sessions') return { get: (id: string) => id === 's1' ? session : undefined }
      if (name === 'permissionPresets') {
        return {
          set(target: any, preset: string) {
            calls.push({ session: target, preset })
          },
        }
      }
      return undefined
    },
  }
  const api = createReaderApi({ ctx, dataDir: data })

  const result = await api.setCompanionPolicy({ sessionId: 's1' })
  assert.equal(result.applied, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].session, session)
  assert.equal(calls[0].preset, 'read-only')
})

test('archived_session_is_reported_and_filtered_from_state', async t => {
  const { library, data } = await makeLibrary(t)
  const ctx = fakeContext()
  const api = createReaderApi({ ctx, dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  await api.setCompanionSession({ bookId, sessionId: 's1' })
  assert.equal((await api.sessionAlive({ sessionId: 's1' })).alive, true)
  ctx.archivedSessionIds.push('s1')
  assert.equal((await api.sessionAlive({ sessionId: 's1' })).alive, false)
  const refreshed = await api.state()
  assert.equal(refreshed.sessions[bookId], undefined)
})
test('session_book_reverses_companion_mapping', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  await api.setCompanionSession({ bookId, sessionId: 'sess-reader' })
  const found = await api.sessionBook({ sessionId: 'sess-reader' })
  assert.equal(found?.bookId, bookId)
  assert.equal(found?.format, 'txt')
  assert.equal(await api.sessionBook({ sessionId: 'sess-missing' }), null)
})
test('binding_a_session_hydrates_role_and_reading_context_before_first_turn', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  await api.setCompanionSession({ bookId, sessionId: 'fresh-session' })
  assert.match(api.companionContextOf('fresh-session'), /<reading_context>/)
  assert.match(api.roleContextOf('fresh-session'), /回答简洁/)
  assert.notEqual(api.readerGuardOf('fresh-session'), '')
})
test('tool_context_prefers_session_reading_over_latest_progress', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'other.txt'), `第一章 另一本\n\n另一本的正文。`, 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const first = state.books.find(book => book.title === 'demo')
  const other = state.books.find(book => book.title === 'other')
  assert.ok(first)
  assert.ok(other)
  await api.saveReadingProgress({ bookId: other!.id, chapterId: 'c001', percent: 50 })
  await api.setCompanionContext({ sessionId: 'session-tool-context', bookId: first!.id, title: first!.title, chapter: '第一章 开始' })
  const context = await api.toolContext({ sessionId: 'session-tool-context' })
  assert.equal(context.bookId, first!.id)
  assert.equal(context.readingSource, 'live')
})
test('reading_view_is_dropped_when_the_session_switches_book', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'other.txt'), `第一章 另一本\n\n另一本的正文。`, 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const first = state.books.find(book => book.title === 'demo')
  const other = state.books.find(book => book.title === 'other')
  assert.ok(first)
  assert.ok(other)

  await api.setCompanionContext({
    sessionId: 'session-switch',
    bookId: first!.id,
    title: first!.title,
    chapter: '第一章 开始',
    view: { mode: 'paged', pageStart: 2, pageEnd: 3, pageTotal: 8, selection: 'A 书的选区' },
  })
  await api.setCompanionContext({
    sessionId: 'session-switch',
    bookId: other!.id,
    title: other!.title,
    chapter: '第一章 另一本',
  })

  const context = await api.toolContext({ sessionId: 'session-switch' })
  assert.equal(context.bookId, other!.id)
  assert.equal(context.view, null)
  assert.equal(context.readingSource, 'live')
  const text = api.companionContextOf('session-switch')
  assert.match(text, /书名：other/)
  assert.doesNotMatch(text, /第 2–3 页/)
  assert.doesNotMatch(text, /A 书的选区/)
})
test('tool_context_hydrates_session_mapping_without_opening_reader', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  await api.setCompanionSession({ bookId, sessionId: 'session-without-ui' })
  await api.saveReadingProgress({ bookId, chapterId: 'c002', chapterTitle: '第二章', chapterFraction: 0.2, percent: 50 })
  const context = await api.toolContext({ sessionId: 'session-without-ui' })
  assert.equal(context.bookId, bookId)
  assert.equal(context.readingSource, 'progress')
  assert.equal(typeof context.readingUpdatedAt, 'number')
  assert.match(api.companionContextOf('session-without-ui'), /书名：demo|书名：/)
  assert.match(api.companionContextOf('session-without-ui'), /来源：上次保存的阅读进度/)
})
test('reading_context_marks_session_source_without_progress', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  await api.setCompanionSession({ bookId, sessionId: 'session-only' })
  const context = await api.toolContext({ sessionId: 'session-only' })
  assert.equal(context.bookId, bookId)
  assert.equal(context.readingSource, 'session')
  assert.equal(typeof context.readingUpdatedAt, 'number')
  assert.match(api.companionContextOf('session-only'), /来源：会话绑定的书籍/)
})
test('reader_context_returns_visible_blocks_without_the_whole_chapter', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(
    join(library, 'visible.txt'),
    '第一章 开始\n\n第一段内容\n\n第二段内容\n\n第三段内容',
    'utf8',
  )
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books.find(book => book.title === 'visible')!.id
  await api.setCompanionContext({
    sessionId: 'session-visible',
    bookId,
    title: 'visible',
    chapter: '第一章 开始',
    view: { mode: 'paged', chapterId: 'c001', pageStart: 1, pageEnd: 1, pageTotal: 3, visibleBlocks: [2, 0, 0] },
  })
  const context = await api.toolContext({ sessionId: 'session-visible' })
  assert.equal(context.visible, null)
  assert.deepEqual(context.visibleRange, {
    chapterId: 'c001',
    blockStart: 0,
    blockEnd: 2,
    offsetStart: 0,
    offsetEnd: 19,
  })

  const withText = await api.toolContext({ sessionId: 'session-visible', includeVisible: true })
  assert.equal(withText.visible.chapterId, 'c001')
  assert.deepEqual(withText.visible.blocks.map((block: any) => block.blockIndex), [0, 2])
  assert.equal(withText.visible.text, '第一段内容\n\n第三段内容')
  assert.equal(withText.visible.blocks[1].locator, `${bookId}:c001:14`)
  assert.equal(withText.visible.truncated, false)
  assert.doesNotMatch(withText.visible.text, /第二段内容/)

  await api.setCompanionContext({
    sessionId: 'session-visible-empty',
    bookId,
    title: 'visible',
    chapter: '第一章 开始',
    view: { mode: 'paged', chapterId: 'c001', pageStart: 1, pageEnd: 1, pageTotal: 3 },
  })
  const empty = await api.toolContext({ sessionId: 'session-visible-empty', includeVisible: true })
  assert.equal(empty.visible, null)
  assert.equal(empty.visibleRange, null)
})
test('reader_context_drops_visible_blocks_after_switching_to_visual_mode', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'visual.txt'), '第一章 开始\n\n第一段内容\n\n第二段内容', 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books.find(book => book.title === 'visual')!.id
  await api.setCompanionContext({
    sessionId: 'session-visual',
    bookId,
    title: 'visual',
    chapter: '第一章 开始',
    view: { mode: 'paged', chapterId: 'c001', pageStart: 1, pageEnd: 1, pageTotal: 2, visibleBlocks: [0] },
  })
  assert.ok((await api.toolContext({ sessionId: 'session-visual', includeVisible: true })).visible)

  // 视觉模式只发布页范围，不再带可见块。
  await api.setCompanionContext({
    sessionId: 'session-visual',
    bookId,
    title: 'visual',
    chapter: '第一章 开始',
    view: { mode: 'paged', pageStart: 2, pageEnd: 2, pageTotal: 2 },
  })
  const context = await api.toolContext({ sessionId: 'session-visual', includeVisible: true })
  assert.equal(context.visible, null)
  assert.equal(context.visibleRange, null)
  assert.equal(context.view.pageStart, 2)
  assert.equal(context.view.visibleBlocks, undefined)
})
test('reader_context_keeps_the_default_payload_small', async t => {
  const { library, data } = await makeLibrary(t)
  let text = ''
  for (let index = 1; index <= 40; index += 1) {
    text += `第${index}章 标题${index}\n\n${'正文内容'.repeat(120)}\n\n`
  }
  await writeFile(join(library, 'long.txt'), text, 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books.find(book => book.title === 'long')!.id
  for (let index = 0; index < 12; index += 1) {
    await api.toolNote({
      action: 'add',
      book: bookId,
      chapter: 'c020',
      quote: `引用${index}`.padEnd(400, '引'),
      note: `批注${index}`.padEnd(400, '注'),
    })
  }
  await new Promise(resolve => setTimeout(resolve, 5))
  await api.toolNote({ action: 'add', book: bookId, chapter: 'c020', quote: '短句批注', note: '短注' })
  await new Promise(resolve => setTimeout(resolve, 5))
  await api.toolNote({ action: 'add', book: bookId, chapter: 'c020', quote: '短句划线', note: '' })
  await api.handleRpc('notes', {
    action: 'add',
    bookId,
    kind: 'bookmark',
    chapterId: 'c020',
    quote: '',
    note: '第 20 页',
  })
  await api.setCompanionContext({
    sessionId: 'session-small',
    bookId,
    title: 'long',
    chapter: '第20章 标题20',
    view: {
      mode: 'paged',
      chapterId: 'c020',
      chapterIndex: 19,
      pageStart: 1,
      pageEnd: 1,
      pageTotal: 9,
      selection: '选'.repeat(4000),
    },
  })

  const context = await api.toolContext({ sessionId: 'session-small' })
  assert.equal(context.tocTotal, 40)
  assert.equal(context.tocTruncated, true)
  assert.equal(context.toc.length, 5)
  assert.equal(context.toc[2].id, 'c020')
  assert.equal(context.view.visibleBlocks, undefined)
  assert.equal(context.view.selection.length, 300)
  assert.equal(context.view.selectionTruncated, true)
  assert.equal('chars' in context.toc[0], false)
  assert.equal('href' in context.toc[0], false)
  assert.equal('jumpUrl' in context, false)
  assert.equal(context.annotationsTotal, 14)
  assert.equal(context.annotationsTruncated, true)
  assert.equal(context.annotations.length, 3)
  assert.equal(context.annotations[0].quote, '短句划线')
  assert.equal(context.annotations[0].hasNote, false)
  assert.equal(context.annotations[0].quoteTruncated, false)
  assert.equal(context.annotations[1].quote, '短句批注')
  assert.equal(context.annotations[1].hasNote, true)
  assert.equal(context.annotations[1].quoteTruncated, false)
  assert.equal(context.annotations[2].quoteTruncated, true)
  assert.ok(context.annotations.every((note: any) => note.quote.length > 0))
  assert.ok(context.annotations.every((note: any) => !('note' in note)))
  assert.ok(context.recentActions.length <= 3)
  assert.ok(context.recentActions.every((action: any) =>
    Object.keys(action).sort().join(',') === 'status,summary,type'))
  assert.ok(JSON.stringify(context).length < 4000, String(JSON.stringify(context).length))
})
test('companion_context_uses_workspace_language', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library, locale: 'en' })
  const bookId = state.books[0].id

  await api.setCompanionContext({
    sessionId: 'session-english-context',
    bookId,
    title: 'demo',
    chapter: 'Chapter one',
    view: { mode: 'paged', pageStart: 2, pageEnd: 3, pageTotal: 8, selection: 'selected' },
  })
  const context = api.companionContextOf('session-english-context')
  assert.match(context, /The following is the current reading position/)
  assert.match(context, /Book: demo/)
  assert.match(context, /View: page 2–3 of 8/)
  assert.match(context, /Source: current reader view/)
  assert.match(context, /Selected text: selected/)
  assert.match(context, /Answer based on the user’s latest question/)
  assert.doesNotMatch(context, /书名|章节|用户选中/)
})

test('reading_view_is_normalized_and_available_from_tool_context', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  const selection = '选'.repeat(5000)
  await api.setCompanionContext({
    sessionId: 'session-view',
    bookId,
    title: 'demo',
    chapter: '第一章 开始',
    view: {
      mode: 'paged',
      pageStart: 2,
      pageEnd: 3,
      pageTotal: 8,
      chapterIndex: 0,
      chapterTotal: 2,
      selection,
      selectionBlockIndex: 4,
      selectionOffset: 12,
    },
  })
  const context = await api.toolContext({ sessionId: 'session-view' })
  assert.equal(context.view.pageStart, 2)
  assert.equal(context.view.pageEnd, 3)
  assert.equal(context.view.pageTotal, 8)
  assert.equal(context.view.selection.length, 300)
  assert.equal(context.view.selectionTruncated, true)
  assert.equal(context.view.selectionBlockIndex, 4)
  assert.equal(context.readingSource, 'live')
  assert.equal(typeof context.readingUpdatedAt, 'number')
  assert.match(api.companionContextOf('session-view'), /来源：当前阅读界面/)
  assert.equal(normalizeReadingView({ pageStart: 0, pageEnd: 'x' }), undefined)
  assert.equal(normalizeReadingView({ selection } as any)?.selection?.length, 4000)
  assert.deepEqual(
    normalizeReadingView({ chapterId: ' c001 ', visibleBlocks: [3, 1, 1, -1, 2.5] as any }),
    { chapterId: 'c001', visibleBlocks: [1, 3] },
  )
})
