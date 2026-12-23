import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CompanionSettings } from '../src/shared/contracts/companion.ts'
import { createReadingContextWriter, RELEASED_SESSION_LIMIT } from '../src/host/modules/companion/reading-context.ts'
import { createCompanionService } from '../src/host/modules/companion/service.ts'
import { saveSessions } from '../src/host/modules/companion/session-store.ts'
import { fakeContext } from './support/api-helpers.ts'

const BOOKS = [
  { id: 'book-a', title: '旧书', format: 'txt' },
  { id: 'book-b', title: '新书', format: 'txt' },
  { id: 'book-c', title: '第三本', format: 'txt' },
]

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => { resolve = res })
  return { promise, resolve }
}

/** 让第一次读取设置卡住，后面的请求正常返回：用来制造“写入已入队但还没落盘”的窗口。 */
function gatedSettings() {
  const gate = deferred<void>()
  let requests = 0
  return {
    open: () => gate.resolve(),
    librarySettings: async () => {
      requests += 1
      if (requests === 1) await gate.promise
      return { workspaceLanguage: 'zh' }
    },
  }
}

async function until(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200 && !check(); attempt += 1) {
    await new Promise<void>(resolve => setTimeout(resolve, 1))
  }
  assert.equal(check(), true, '等待状态变化超时')
}

function serviceFor(options: {
  dataDir: string
  readings: Map<string, any>
  contexts: Map<string, any>
  librarySettings: () => Promise<any>
  ctx?: any
  books?: () => Promise<any[]>
  progress?: () => Promise<any>
}) {
  return createCompanionService({
    dataDir: options.dataDir,
    ...(options.ctx ? { ctx: options.ctx } : {}),
    books: options.books ?? (async () => BOOKS),
    progress: options.progress ?? (async () => ({})),
    librarySettings: options.librarySettings,
    workspaceLanguage: () => 'zh',
    updateSettings: async (current: CompanionSettings) => current,
    notes: { enabled: () => false, rebuild: async () => 0 },
    memory: { enabled: () => false, rebuild: async () => 0 },
    recentActions: () => [],
    readings: options.readings,
    contexts: options.contexts,
  } as any)
}

test('rebinding_a_session_drops_writes_queued_for_the_previous_book', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-generations-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-a': { sessionId: 's1', updatedAt: 1 } })
  const readings = new Map<string, any>([
    ['s1', { bookId: 'book-a', title: '旧书', chapter: '旧章', source: 'live', updatedAt: 1 }],
  ])
  const contexts = new Map<string, any>([['s1', { text: '旧书上下文', updatedAt: 1, language: 'zh' }]])
  const settings = gatedSettings()
  const service = serviceFor({ dataDir: data, readings, contexts, librarySettings: settings.librarySettings })

  // 旧书的写入排在慢设置后面，改绑时还没落盘。
  const stale = service.setCompanionContext({ sessionId: 's1', bookId: 'book-a', title: '旧书', chapter: '旧章' })
  await new Promise<void>(resolve => setImmediate(resolve))
  const rebinding = service.setCompanionSession({ bookId: 'book-b', sessionId: 's1' })
  // 改绑的解绑先同步丢弃上下文，再等排队写入依次执行。
  await until(() => !contexts.has('s1'))
  settings.open()
  const [staleResult] = await Promise.all([stale, rebinding])

  assert.equal(staleResult.characters, 0, '改绑后旧书的迟到写入被丢弃')
  assert.equal(readings.get('s1')?.bookId, 'book-b', '阅读位置落在新书')
  assert.match(contexts.get('s1')?.text ?? '', /新书/)
  assert.doesNotMatch(contexts.get('s1')?.text ?? '', /旧书/)
})

test('blank_session_cleanup_drops_writes_queued_before_it', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-generations-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-a': { sessionId: 'blank', updatedAt: 1 } })
  const ctx = fakeContext({ sessionQuery: { async readSession() { return { events: [] } } } })
  const readings = new Map<string, any>()
  const contexts = new Map<string, any>()
  const settings = gatedSettings()
  const service = serviceFor({ dataDir: data, readings, contexts, ctx, librarySettings: settings.librarySettings })

  const late = service.setCompanionContext({ sessionId: 'blank', bookId: 'book-a', title: '旧书', chapter: '旧章' })
  await new Promise<void>(resolve => setImmediate(resolve))
  const cleaned = await service.cleanupBlankSessions()
  assert.deepEqual(cleaned, { count: 1 })
  assert.deepEqual(ctx.archivedSessionIds, ['blank'])
  settings.open()
  await late

  assert.equal(contexts.has('blank'), false, '清理后迟到的写入不复活上下文')
  assert.equal(readings.has('blank'), false, '清理后迟到的写入不复活阅读位置')
})

test('released_generations_stay_bounded_and_still_drop_late_writes', async () => {
  const readings = new Map<string, any>()
  const contexts = new Map<string, any>()
  const settings = gatedSettings()
  const writer = createReadingContextWriter({
    readings,
    contexts,
    librarySettings: settings.librarySettings,
    recentActions: () => [],
    notes: { enabled: () => false, rebuild: async () => 0 },
    memory: { enabled: () => false, rebuild: async () => 0 },
  } as any)

  await writer.release('s1')
  const stale = writer({ sessionId: 's1', bookId: 'book-a', title: '旧书', chapter: '旧章', source: 'live', updatedAt: 1 })
  await new Promise<void>(resolve => setImmediate(resolve))
  // 释放足够多的会话，把 s1 挤出代次表上限。
  for (let index = 0; index <= RELEASED_SESSION_LIMIT; index += 1) await writer.release(`gone-${index}`)
  settings.open()
  const result = await stale

  assert.equal(result.characters, 0, '释放后入队的迟到写入不复活上下文')
  assert.equal(readings.has('s1'), false)
  assert.equal(contexts.has('s1'), false)
  // 重新选择会话会走 rebind：之后的新书写入照常生效。
  await writer.rebind('s1')
  await writer({ sessionId: 's1', bookId: 'book-b', title: '新书', chapter: '新章', source: 'live', updatedAt: 2 })
  assert.equal(readings.get('s1')?.bookId, 'book-b', '重新绑定后的新写入正常生效')
})

/** BUG-315：释放大量会话时回收代次条目，不能顺手丢掉正在排队的合法写入。 */
test('recycling_generations_keeps_queued_writes', async () => {
  const readings = new Map<string, any>()
  const contexts = new Map<string, any>()
  const settings = gatedSettings()
  const writer = createReadingContextWriter({
    readings,
    contexts,
    librarySettings: settings.librarySettings,
    recentActions: () => [],
    notes: { enabled: () => false, rebuild: async () => 0 },
    memory: { enabled: () => false, rebuild: async () => 0 },
  } as any)

  const legit = writer({ sessionId: 's1', bookId: 'book-a', title: '旧书', chapter: '旧章', source: 'live', updatedAt: 1 })
  await new Promise<void>(resolve => setImmediate(resolve))
  for (let index = 0; index <= RELEASED_SESSION_LIMIT * 2; index += 1) await writer.release(`gone-${index}`)
  settings.open()
  await legit

  assert.equal(readings.get('s1')?.bookId, 'book-a', '排队中的合法写入不被回收误丢')
  assert.match(contexts.get('s1')?.text ?? '', /旧书/)
})

/** BUG-315：改绑之后才入队的旧书请求也要丢弃，同时新书的正常写入必须生效。 */
test('writes_enqueued_after_a_rebind_keep_the_new_book', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-generations-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-a': { sessionId: 's1', updatedAt: 1 } })
  const readings = new Map<string, any>([
    ['s1', { bookId: 'book-a', title: '旧书', chapter: '旧章', source: 'live', updatedAt: 1 }],
  ])
  const contexts = new Map<string, any>([['s1', { text: '旧书上下文', updatedAt: 1, language: 'zh' }]])
  const service = serviceFor({
    dataDir: data,
    readings,
    contexts,
    librarySettings: async () => ({ workspaceLanguage: 'zh' }),
  })

  await service.setCompanionSession({ bookId: 'book-b', sessionId: 's1' })
  // 客户端还停在旧书界面：改绑之后才入队的旧书请求。
  const late = service.setCompanionContext({ sessionId: 's1', bookId: 'book-a', title: '旧书', chapter: '旧章' })
  const fresh = service.setCompanionContext({ sessionId: 's1', bookId: 'book-b', title: '新书', chapter: '新章' })
  await Promise.all([late, fresh])

  assert.equal(readings.get('s1')?.bookId, 'book-b', '旧书请求不能把阅读位置改回去')
  assert.match(contexts.get('s1')?.text ?? '', /新书/)
  assert.doesNotMatch(contexts.get('s1')?.text ?? '', /旧书/)
})

/** BUG-326：A→B→C 之后，迟到的 A 请求也要被挡住，不能覆盖 C 的阅读位置。 */
test('rebinding_twice_drops_writes_of_every_earlier_book', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-generations-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-a': { sessionId: 's1', updatedAt: 1 } })
  const readings = new Map<string, any>([
    ['s1', { bookId: 'book-a', title: '旧书', chapter: '旧章', source: 'live', updatedAt: 1 }],
  ])
  const contexts = new Map<string, any>([['s1', { text: '旧书上下文', updatedAt: 1, language: 'zh' }]])
  const service = serviceFor({
    dataDir: data,
    readings,
    contexts,
    librarySettings: async () => ({ workspaceLanguage: 'zh' }),
  })

  await service.setCompanionSession({ bookId: 'book-b', sessionId: 's1' })
  await service.setCompanionSession({ bookId: 'book-c', sessionId: 's1' })
  // 客户端还停在最早那本书：改绑两次之后才入队的 A 请求。
  await service.setCompanionContext({ sessionId: 's1', bookId: 'book-a', title: '旧书', chapter: '旧章' })

  assert.equal(readings.get('s1')?.bookId, 'book-c', '阅读位置留在第三本书')
  assert.doesNotMatch(contexts.get('s1')?.text ?? '', /旧书/, '更早的书晚于改绑的写入被丢弃')
  await service.setCompanionContext({ sessionId: 's1', bookId: 'book-c', title: '第三本', chapter: '第三章' })
  assert.match(contexts.get('s1')?.text ?? '', /第三本/, '第三本书的写入照常生效')
  assert.equal(readings.get('s1')?.chapter, '第三章')
})

/** BUG-326：改绑时内存里还没有 reading，第一次旧书请求同样要被丢弃。 */
test('rebinding_without_a_reading_still_drops_the_previous_books_write', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-generations-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-a': { sessionId: 's1', updatedAt: 1 } })
  const readings = new Map<string, any>()
  const contexts = new Map<string, any>()
  const service = serviceFor({
    dataDir: data,
    readings,
    contexts,
    librarySettings: async () => ({ workspaceLanguage: 'zh' }),
  })

  // 改绑时 readings 为空：归属必须来自改绑参数而不是内存里的阅读位置。
  await service.setCompanionSession({ bookId: 'book-b', sessionId: 's1' })
  await service.setCompanionContext({ sessionId: 's1', bookId: 'book-a', title: '旧书', chapter: '旧章' })

  assert.equal(readings.get('s1')?.bookId, 'book-b', '阅读位置不回到旧书')
  assert.doesNotMatch(contexts.get('s1')?.text ?? '', /旧书/, '改绑后的旧书请求被丢弃')
})

/** BUG-333：重启后 sessions.json 已有绑定而内存 readings 为空时，补建必须先建立会话归属。 */
test('backfill_claims_the_session_owner', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-generations-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-b': { sessionId: 's1', updatedAt: 2 } })
  const readings = new Map<string, any>()
  const contexts = new Map<string, any>()
  const service = serviceFor({
    dataDir: data,
    readings,
    contexts,
    librarySettings: async () => ({ workspaceLanguage: 'zh' }),
  })

  await service.syncCompanionContexts()
  assert.equal(readings.get('s1')?.bookId, 'book-b', '启动补建建立归属')
  // 旧书 A 的客户端迟到写入：sessions.json 已把 s1 绑给 B。
  await service.setCompanionContext({ sessionId: 's1', bookId: 'book-a', title: '旧书', chapter: '旧章' })
  assert.equal(readings.get('s1')?.bookId, 'book-b', '旧书迟到写入被拒绝')
  assert.doesNotMatch(contexts.get('s1')?.text ?? '', /旧书/, '上下文仍是归属书')
  await service.setCompanionContext({ sessionId: 's1', bookId: 'book-b', title: '新书', chapter: '新章' })
  assert.match(contexts.get('s1')?.text ?? '', /新书/, '归属书的写入照常生效')
  assert.equal(readings.get('s1')?.chapter, '新章')
})

/** BUG-333：首次写入（ensureSessionReading）同样从 sessions 映射认领归属，不能视为任意书可写。 */
test('first_write_claims_the_owner', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-generations-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-b': { sessionId: 's1', updatedAt: 2 } })
  const readings = new Map<string, any>()
  const contexts = new Map<string, any>()
  const service = serviceFor({
    dataDir: data,
    readings,
    contexts,
    librarySettings: async () => ({ workspaceLanguage: 'zh' }),
  })

  await service.ensureSessionReading('s1')
  assert.equal(readings.get('s1')?.bookId, 'book-b', '首次写入按映射建立归属')
  await service.setCompanionContext({ sessionId: 's1', bookId: 'book-a', title: '旧书', chapter: '旧章' })
  assert.equal(readings.get('s1')?.bookId, 'book-b', '没有归属时不能按任意书写入')
  assert.doesNotMatch(contexts.get('s1')?.text ?? '', /旧书/)
})

/** BUG-340：补建读到映射快照后用户改绑，过期快照不得把归属抢回旧书。 */
test('stale_backfill_does_not_take_the_owner_back', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-generations-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-b': { sessionId: 's1', updatedAt: 1 } })
  const readings = new Map<string, any>()
  const contexts = new Map<string, any>()
  let releaseBooks!: () => void
  const booksGate = new Promise<void>(resolve => { releaseBooks = resolve })
  let bookReads = 0
  const service = serviceFor({
    dataDir: data,
    readings,
    contexts,
    librarySettings: async () => ({ workspaceLanguage: 'zh' }),
    // 只卡住补建那一次书库读取：改绑自己的补建照常完成。
    books: async () => {
      bookReads += 1
      if (bookReads === 1) await booksGate
      return BOOKS
    },
  })

  const stale = service.ensureSessionReading('s1')
  await until(() => bookReads === 1)
  // 补建还在等书库时用户把会话改绑到第三本书。
  await service.setCompanionSession({ bookId: 'book-c', sessionId: 's1' })
  releaseBooks()
  await stale

  assert.equal(readings.get('s1')?.bookId, 'book-c', '过期快照不得抢回归属')
  await service.setCompanionContext({ sessionId: 's1', bookId: 'book-b', title: '新书', chapter: '新章' })
  assert.equal(readings.get('s1')?.bookId, 'book-c', '旧书 B 的迟到写入被拒绝')
  assert.doesNotMatch(contexts.get('s1')?.text ?? '', /新书/)
  await service.setCompanionContext({ sessionId: 's1', bookId: 'book-c', title: '第三本', chapter: '第三章' })
  assert.match(contexts.get('s1')?.text ?? '', /第三本/, '当前书 C 的写入照常生效')
  assert.equal(readings.get('s1')?.chapter, '第三章')
})

/** BUG-341：reading 已存在但没有归属时，启动同步仍要补建，旧书写入被拒。 */
test('startup_sync_backfills_the_owner_of_an_existing_reading', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-generations-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-b': { sessionId: 's1', updatedAt: 2 } })
  // 旧书 A 的 live 写入抢在启动同步前建了 reading：有阅读位置但没有归属。
  const readings = new Map<string, any>([
    ['s1', { bookId: 'book-a', title: '旧书', chapter: '旧章', source: 'live', updatedAt: 1 }],
  ])
  const contexts = new Map<string, any>()
  const service = serviceFor({ dataDir: data, readings, contexts, librarySettings: async () => ({ workspaceLanguage: 'zh' }) })

  await service.syncCompanionContexts()
  assert.equal(readings.get('s1')?.bookId, 'book-b', '启动同步按映射补建归属')
  await service.setCompanionContext({ sessionId: 's1', bookId: 'book-a', title: '旧书', chapter: '旧章' })
  assert.equal(readings.get('s1')?.bookId, 'book-b', '补建后旧书写入被拒绝')
  assert.doesNotMatch(contexts.get('s1')?.text ?? '', /旧书/)
  await service.setCompanionContext({ sessionId: 's1', bookId: 'book-b', title: '新书', chapter: '新章' })
  assert.match(contexts.get('s1')?.text ?? '', /新书/, '归属书的写入照常生效')
  assert.equal(readings.get('s1')?.chapter, '新章')
})

/** BUG-347：补建遇到同书更新的 live 位置时保留原位置与来源，不被旧保存进度降级。 */
test('backfill_keeps_a_newer_live_reading_over_older_progress', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-generations-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  await saveSessions(data, { 'book-b': { sessionId: 's1', updatedAt: 2 } })
  const readings = new Map<string, any>([
    ['s1', { bookId: 'book-b', title: '新书', chapter: '新章', view: { pageStart: 3 }, source: 'live', updatedAt: 200 }],
  ])
  const contexts = new Map<string, any>()
  const service = serviceFor({
    dataDir: data, readings, contexts,
    librarySettings: async () => ({ workspaceLanguage: 'zh' }),
    progress: async () => ({ 'book-b': { chapterId: 'c1', chapterTitle: '旧章', chapterFraction: 0.1, updatedAt: 50 } }),
  })
  await service.syncCompanionContexts()
  assert.equal(readings.get('s1')?.source, 'live', '不清空 live 来源')
  assert.equal(readings.get('s1')?.updatedAt, 200, '不降级为更旧进度时间')
  assert.equal(readings.get('s1')?.chapter, '新章')
  assert.deepEqual(readings.get('s1')?.view, { pageStart: 3 })
  await service.setCompanionContext({ sessionId: 's1', bookId: 'book-a', title: '旧书', chapter: '旧章' })
  assert.equal(readings.get('s1')?.bookId, 'book-b', '补建同时建立归属')
})

/** BUG-348：同书已有无 owner 的 reading 时绑定仍要认领归属，旧书迟到写入被拒。 */
test('same_book_binding_claims_the_owner_of_an_existing_reading', async t => {
  const data = await mkdtemp(join(tmpdir(), 'dsh-readpilot-generations-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const readings = new Map<string, any>([
    ['s1', { bookId: 'book-b', title: '新书', chapter: '新章', source: 'progress', updatedAt: 200 }],
  ])
  const contexts = new Map<string, any>()
  const service = serviceFor({ dataDir: data, readings, contexts, librarySettings: async () => ({ workspaceLanguage: 'zh' }) })

  await service.setCompanionSession({ bookId: 'book-b', sessionId: 's1' })
  assert.equal(readings.get('s1')?.bookId, 'book-b', '同书绑定保留既有阅读位置')
  await service.setCompanionContext({ sessionId: 's1', bookId: 'book-a', title: '旧书', chapter: '旧章' })
  assert.equal(readings.get('s1')?.bookId, 'book-b', '无 owner reading 不能当作归属已建立')
  assert.doesNotMatch(contexts.get('s1')?.text ?? '', /旧书/, '旧书迟到写入被拒绝')
})
