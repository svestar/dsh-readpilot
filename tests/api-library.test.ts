import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createReaderApi } from '../src/host/app.ts'
import { createCompanionService } from '../src/host/modules/companion/service.ts'
import { saveSessions } from '../src/host/modules/companion/session-store.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'
test('book_tags_persist_and_validate', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id

  await api.setBookTags({ bookId, tags: ['技术', '技术', '待读'] })
  assert.deepEqual((await api.state()).tags[bookId], ['技术', '待读'])

  const reloaded = createReaderApi({ ctx: fakeContext(), dataDir: data })
  assert.deepEqual((await reloaded.state()).tags[bookId], ['技术', '待读'])

  await reloaded.setBookTags({ bookId, tags: [] })
  assert.equal((await reloaded.state()).tags[bookId], undefined)
  await assert.rejects(
    () => reloaded.setBookTags({ bookId, tags: ['x'.repeat(25)] }),
    /24/,
  )
})

test('progress_percent_persists', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  await api.saveReadingProgress({ bookId, chapterId: 'c002', chapterTitle: '第二章', chapterFraction: 0.25, percent: 42.5 })
  const progress = (await api.state()).progress[bookId]
  assert.equal(progress.chapterId, 'c002')
  assert.equal(progress.percent, 42.5)
  assert.equal(progress.chapterFraction, 0.25)
})

test('configure_creates_workspace', async t => {
  const { library, data } = await makeLibrary(t)
  const ctx = fakeContext()
  const api = createReaderApi({ ctx, dataDir: data })

  const first = await api.configureLibrary({ path: library })
  assert.ok(first.settings.workspaceId)
  assert.equal(first.settings.workspaceLanguage, 'zh')
  assert.equal(ctx.workspaces.length, 1)
  assert.equal(first.books.length, 1)
  const promptFile = await readFile(join(library, 'AGENTS.md'), 'utf8')
  assert.match(promptFile, /dsh-readpilot:prompt:begin/)
  assert.equal((await api.state()).books.length, 1)

  const second = await api.configureLibrary({ path: library })
  assert.equal(ctx.workspaces.length, 1)
  assert.equal(second.settings.workspaceId, first.settings.workspaceId)
})

test('configure_records_workspace_language_once', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })

  const first = await api.configureLibrary({ path: library, locale: 'en' })
  assert.equal(first.settings.workspaceLanguage, 'en')
  const english = await readFile(join(library, 'AGENTS.md'), 'utf8')
  assert.match(english, /workspace-language:en/)
  assert.match(english, /## Reading assistant/)

  const second = await api.configureLibrary({ path: library, locale: 'zh' })
  assert.equal(second.settings.workspaceLanguage, 'en')
  const frozen = await readFile(join(library, 'AGENTS.md'), 'utf8')
  assert.match(frozen, /workspace-language:en/)
  assert.match(frozen, /## Reading assistant/)
})

test('configure_reuses_copied_prompt_language', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  await api.configureLibrary({ path: library, locale: 'en' })

  const other = join(library, '..', 'copied-library')
  await mkdir(other, { recursive: true })
  await copyFile(join(library, 'AGENTS.md'), join(other, 'AGENTS.md'))

  const state = await api.configureLibrary({ path: other, locale: 'zh' })
  assert.equal(state.settings.workspaceLanguage, 'en')
  const prompt = await readFile(join(other, 'AGENTS.md'), 'utf8')
  assert.match(prompt, /workspace-language:en/)
  assert.match(prompt, /## Reading assistant/)
})

test('session_mapping_persists', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  await api.setCompanionSession({ bookId, sessionId: 'session-1' })

  const reloaded = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const next = await reloaded.state()
  assert.equal(next.sessions[bookId].sessionId, 'session-1')
  await reloaded.setCompanionSession({ bookId, sessionId: null })
  assert.equal((await reloaded.state()).sessions[bookId], undefined)
})

test('unbinding_a_book_releases_the_session_context', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  await api.setCompanionSession({ bookId, sessionId: 'session-unbind' })
  assert.match(api.companionContextOf('session-unbind'), /<reading_context>/)

  const binding = await api.setCompanionSession({ bookId, sessionId: null })
  assert.deepEqual(binding, { bookId, sessionId: null, unboundBookIds: [] })
  assert.equal(api.companionContextOf('session-unbind'), '')
  assert.equal(api.readerGuardOf('session-unbind'), '')
  assert.equal(await api.sessionBook({ sessionId: 'session-unbind' }), null)
})

test('rebinding_a_book_releases_the_previous_session_context', async t => {
  const { library, data } = await makeLibrary(t)
  await writeFile(join(library, 'other.txt'), `第一章 另一本\n\n另一本的正文。`, 'utf8')
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const demo = state.books.find(book => book.title === 'demo')!
  const other = state.books.find(book => book.title === 'other')!
  await api.setCompanionSession({ bookId: demo.id, sessionId: 'session-demo' })
  await api.setCompanionSession({ bookId: other.id, sessionId: 'session-other' })
  assert.match(api.companionContextOf('session-other'), /书名：other/)

  // 把 demo 的会话改绑到 other：other 原来的会话脱离，被移走的会话指向新书。
  const binding = await api.setCompanionSession({ bookId: other.id, sessionId: 'session-demo' })
  assert.deepEqual(binding.unboundBookIds, [demo.id])
  assert.equal(api.companionContextOf('session-other'), '')
  assert.equal(await api.sessionBook({ sessionId: 'session-other' }), null)
  assert.equal((await api.sessionBook({ sessionId: 'session-demo' }))?.bookId, other.id)
  assert.match(api.companionContextOf('session-demo'), /书名：other/)
  assert.doesNotMatch(api.companionContextOf('session-demo'), /书名：demo/)
})

test('released_session_drops_late_context_writes', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  await saveSessions(data, { [bookId]: { sessionId: 'session-late', updatedAt: 1 } })
  const readings = new Map<string, any>()
  const contexts = new Map<string, any>()
  const gates: Array<() => void> = []
  let holding = true
  const service = createCompanionService({
    dataDir: data,
    books: async () => state.books,
    progress: async () => ({}),
    librarySettings: async () => {
      if (holding) await new Promise<void>(resolve => gates.push(resolve))
      return { workspaceLanguage: 'zh' }
    },
    workspaceLanguage: () => 'zh',
    updateSettings: async (current: any) => current,
    notes: { enabled: () => false, rebuild: async () => 0 },
    memory: { enabled: () => false, rebuild: async () => 0 },
    recentActions: () => [],
    readings,
    contexts,
  } as any)

  // 两个写入排在慢 apply 后面，解绑时都还没落盘。
  const slow = service.setCompanionContext({ sessionId: 'session-late', bookId, title: 'demo', chapter: '第一章' })
  const queued = service.setCompanionContext({ sessionId: 'session-late', bookId, title: 'demo', chapter: '第二章' })
  await new Promise(resolve => setImmediate(resolve))
  await service.setCompanionSession({ bookId, sessionId: null })
  holding = false
  gates.forEach(release => release())
  await Promise.all([slow, queued])
  assert.equal(readings.has('session-late'), false, '解绑后迟到的写入不复活阅读位置')
  assert.equal(contexts.has('session-late'), false, '解绑后迟到的写入不复活上下文')

  await service.setCompanionSession({ bookId, sessionId: 'session-late' })
  assert.equal(readings.get('session-late')?.bookId, bookId, '重新绑定后恢复写入阅读位置')
  assert.match(contexts.get('session-late')?.text ?? '', /书名：demo/)
})

test('search_returns_locator', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  const opened = await api.open({ bookId })
  assert.equal(opened.supported, true)
  assert.equal(opened.toc.length, 2)

  const result = await api.search({ bookId, query: '再见' })
  assert.equal(result.matches.length, 1)
  assert.equal(result.booksScanned, 1)
  assert.equal(result.booksTotal, 1)
  assert.equal(result.truncated, false)
  const hit = result.matches[0]
  assert.equal(hit.kind, 'text')
  if (hit.kind !== 'text') assert.fail('expected a text hit')
  assert.match(hit.locator, /:c002:/)
  assert.match(hit.jumpUrl, /dsh-readpilot\.invalid\/jump\?book=/)
  assert.equal(hit.chapterTitle, '第二章 继续')
  assert.equal(hit.source?.location.bookId, bookId)
  assert.equal(hit.source?.location.chapterId, 'c002')
  assert.equal(hit.source?.location.offset, hit.offset)
  assert.equal(hit.source?.quote, '再见')
})

test('rename_preserves_book_id_and_notes', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  await api.handleRpc('notes', {
    action: 'add',
    bookId,
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '测试引用',
    note: '改名后仍在',
  })

  await rename(join(library, 'demo.txt'), join(library, 'renamed.txt'))
  const after = await api.rescan()
  assert.equal(after.books.length, 1)
  assert.equal(after.books[0].id, bookId)
  assert.equal(after.books[0].path, join(library, 'renamed.txt'))
  const notes = await api.handleRpc('notes', { action: 'list', bookId })
  assert.equal(notes.value.notes.length, 1)
})

test('duplicate_with_user_data_cannot_delete', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  await api.configureLibrary({ path: library })
  await copyFile(join(library, 'demo.txt'), join(library, 'demo-copy.txt'))
  const duplicated = await api.rescan()
  const duplicate = duplicated.books.find(book => book.duplicateOf)!
  await api.handleRpc('notes', {
    action: 'add',
    bookId: duplicate.id,
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '副本引用',
    note: '副本笔记',
  })
  await assert.rejects(
    () => api.deleteDuplicate({ bookId: duplicate.id }),
    /不能直接删除/,
  )
})

test('duplicate_copy_can_be_deleted', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const canonicalId = state.books[0].id
  await copyFile(join(library, 'demo.txt'), join(library, 'demo-copy.txt'))

  const duplicated = await api.rescan()
  assert.equal(duplicated.books.length, 2)
  const duplicate = duplicated.books.find(book => book.duplicateOf)!
  assert.equal(duplicate.duplicateOf, canonicalId)

  const deleted = await api.deleteDuplicate({ bookId: duplicate.id })
  assert.deepEqual(deleted.books.map(book => book.id), [canonicalId])
  await assert.rejects(() => stat(join(library, 'demo-copy.txt')))
})

test('delete_primary_promotes_copy_and_keeps_notes', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const canonicalId = state.books[0].id
  await api.handleRpc('notes', {
    action: 'add',
    bookId: canonicalId,
    chapterId: 'c001',
    blockIndex: 0,
    offset: 0,
    quote: '主记录引用',
    note: '主记录笔记',
  })
  await copyFile(join(library, 'demo.txt'), join(library, 'demo-copy.txt'))
  await api.rescan()

  const after = await api.deleteDuplicate({ bookId: canonicalId })
  assert.equal(after.books.length, 1)
  assert.equal(after.books[0].id, canonicalId)
  assert.equal(after.books[0].path, join(library, 'demo-copy.txt'))
  const notes = await api.handleRpc('notes', { action: 'list', bookId: canonicalId })
  assert.equal(notes.value.notes.length, 1)
})

test('library_search_reports_scan_scope', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-api-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  t.after(() => rm(root, { recursive: true, force: true }))
  for (let index = 1; index <= 21; index += 1) {
    await writeFile(
      join(library, `book-${String(index).padStart(2, '0')}.txt`),
      `第一章 开始\n\n唯一关键词 ${index}`,
      'utf8',
    )
  }
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  await api.configureLibrary({ path: library })

  const result = await api.search({ query: '唯一关键词', limit: 50 })
  assert.equal(result.booksTotal, 21)
  assert.equal(result.booksScanned, 20)
  assert.equal(result.matches.length, 20)
  assert.equal(result.truncated, true)
  assert.equal(result.unreadable, false)
})

test('library_scan_is_cached_until_rescan', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const configured = await api.configureLibrary({ path: library })
  assert.equal(configured.books.length, 1)

  await writeFile(join(library, 'added.txt'), '第一章 新书\n\n新增内容', 'utf8')
  const cached = await api.state()
  assert.equal(cached.books.length, 1)

  const forced = await api.handleRpc('rescan', {})
  assert.equal(forced.ok, true)
  assert.equal((forced as any).value.books.length, 2)
})
test('library_scan_watch_invalidates_cache', async t => {
  const { library, data } = await makeLibrary(t)
  const callbacks: Array<() => void> = []
  let closed = false
  const fs = {
    async resolve(path: string) {
      return { targetKey: path, displayPath: path }
    },
    async watch(_target: any, changed: () => void) {
      callbacks.push(changed)
      return async () => { closed = true }
    },
  }
  const api = createReaderApi({ ctx: fakeContext({ fs }), dataDir: data })
  const configured = await api.configureLibrary({ path: library })
  assert.equal(configured.books.length, 1)
  assert.equal(callbacks.length, 1)

  await writeFile(join(library, 'watched.txt'), '第一章 新书\n\n内容', 'utf8')
  assert.equal((await api.state()).books.length, 1)
  callbacks[0]()
  assert.equal((await api.state()).books.length, 2)

  await api.dispose()
  assert.equal(closed, true)
})

test('book_assets_serve_library_images_and_rewrite_chapter_urls', async t => {
  const { library, data } = await makeLibrary(t)
  const api = createReaderApi({ ctx: fakeContext(), dataDir: data })
  const state = await api.configureLibrary({ path: library })
  const bookId = state.books[0].id
  await writeFile(join(library, 'cover.png'), Buffer.from('png-bytes'), 'utf8')

  const asset = await api.bookAsset({ bookId, path: 'cover.png' })
  assert.equal(asset.contentType, 'image/png')
  assert.equal(asset.bytes.toString('utf8'), 'png-bytes')
  await assert.rejects(
    () => api.bookAsset({ bookId, path: '../outside.png' }),
    /越界|invalid-path/,
  )

  await writeFile(join(library, 'pic.md'), '![图](cover.png)\n\n正文。', 'utf8')
  const refreshed = await api.handleRpc('rescan', {})
  assert.equal(refreshed.ok, true)
  const markdown = (refreshed as any).value.books.find((book: any) => book.title === 'pic')
  assert.ok(markdown)
  const opened = await api.open({ bookId: markdown.id })
  const content = await api.chapter({ bookId: markdown.id, chapterId: opened.toc[0].id })
  assert.equal(content.blocks[0].type, 'image')
  assert.match(content.blocks[0].src!, /^\/api\/dsh-readpilot\/book-asset\?bookId=/)
})
