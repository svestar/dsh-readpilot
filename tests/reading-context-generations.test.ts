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
}) {
  return createCompanionService({
    dataDir: options.dataDir,
    ...(options.ctx ? { ctx: options.ctx } : {}),
    books: async () => BOOKS,
    progress: async () => ({}),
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
  // 释放足够多的会话，把 s1 的代次条目挤出上限。
  for (let index = 0; index <= RELEASED_SESSION_LIMIT; index += 1) await writer.release(`gone-${index}`)
  settings.open()
  const result = await stale

  assert.equal(result.characters, 0, '代次条目被淘汰后旧代次请求仍被丢弃')
  assert.equal(readings.has('s1'), false)
  assert.equal(contexts.has('s1'), false)
  await writer({ sessionId: 's1', bookId: 'book-b', title: '新书', chapter: '新章', source: 'live', updatedAt: 2 })
  assert.equal(readings.get('s1')?.bookId, 'book-b', '淘汰后新写入正常生效')
})
