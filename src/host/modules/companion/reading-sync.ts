import type { CompanionReadingRecord, SessionMap } from '../../../shared/contracts/companion.ts'
import type { ProgressMap } from '../../../shared/contracts/library.ts'
import type { Book } from '../library/book.ts'
import { hydratedReading, type CompanionContextUpdate } from './reading-context.ts'
import { loadSessions } from './session-store.ts'

/** sessions 映射里该会话当前归属的书：多条时取最近更新的那条。 */
export function ownerBookOf(sessions: SessionMap, sessionId: string): string | undefined {
  let latest: { bookId: string; updatedAt: number } | undefined
  for (const [bookId, entry] of Object.entries(sessions)) {
    if (entry.sessionId !== sessionId) continue
    const updatedAt = entry.updatedAt ?? 0
    if (!latest || updatedAt > latest.updatedAt) latest = { bookId, updatedAt }
  }
  return latest?.bookId
}

export interface ReadingSyncOptions {
  dataDir: string
  readings: Map<string, CompanionReadingRecord>
  books(): Promise<Book[]>
  progress(): Promise<ProgressMap>
  /** 排队写入一条阅读上下文；归属认领在写入队列内完成。 */
  write(input: CompanionContextUpdate): Promise<unknown>
  /** 该会话是否已认领归属书：只有 reading 不算补建完成。 */
  hasOwner(sessionId: string): boolean
  rebuildBookContexts(bookId: string): Promise<void>
  /** 启动同步时重新读一遍设置，较新的内存设置有优先权。 */
  syncSettings(): Promise<unknown>
}

/**
 * 会话阅读位置的补建与刷新。归属一律来自 sessions 映射，
 * 认领交给写入队列对照最新映射，早先读到的快照不能决定归属。
 */
export function createReadingSync(options: ReadingSyncOptions) {
  /** 同书已有 reading 是否保留：映射快照不降级，已有 live 位置也优先于更旧或同时的进度快照。 */
  function keepsReading(existing: CompanionReadingRecord, bookId: string, hydrated: ReturnType<typeof hydratedReading>): boolean {
    if (existing.bookId !== bookId) return false
    if (hydrated.source === 'session') return true
    if (existing.updatedAt !== hydrated.updatedAt) return existing.updatedAt > hydrated.updatedAt
    return existing.source === 'live'
  }

  function claimReading(sessionId: string, book: Book, hydrated: ReturnType<typeof hydratedReading>): CompanionContextUpdate {
    const existing = options.readings.get(sessionId)
    const keep = existing && keepsReading(existing, book.id, hydrated) ? existing : undefined
    return {
      sessionId,
      bookId: book.id,
      title: keep?.title ?? book.title,
      chapter: keep?.chapter ?? hydrated.chapter,
      view: keep?.view,
      source: keep?.source ?? hydrated.source,
      updatedAt: keep?.updatedAt ?? hydrated.updatedAt,
      ownerBookId: book.id,
    }
  }

  async function ensureSessionReading(sessionId: string): Promise<CompanionReadingRecord | undefined> {
    const existing = options.readings.get(sessionId)
    // 有归属才算补建完成：reading 存在但没有 owner 时仍要认领，否则旧书写入会被一直接受。
    if (existing && existing.source !== 'session' && options.hasOwner(sessionId)) return existing
    const [sessions, books, progress] = await Promise.all([
      loadSessions(options.dataDir),
      options.books(),
      options.progress(),
    ])
    const entries = Object.entries(sessions)
      .filter(([, entry]) => entry.sessionId === sessionId)
      .sort((left, right) => (left[1].updatedAt ?? 0) - (right[1].updatedAt ?? 0))
    const latest = entries.at(-1)
    // 没有映射就没有权威归属：live 写入的阅读位置原样保留。
    if (!latest) return existing
    const [bookId, session] = latest
    const book = books.find(candidate => candidate.id === bookId)
    if (!book) return existing
    const hydrated = hydratedReading(book.id, session.updatedAt, progress)
    if (existing && existing.bookId === book.id && options.hasOwner(sessionId) && hydrated.source === 'session') return existing
    // 快照过期（期间已改绑）时写入在队列内被丢弃，这里返回的是当前最新的 reading。
    await options.write(claimReading(sessionId, book, hydrated))
    return options.readings.get(sessionId)
  }

  async function syncCompanionContexts(): Promise<void> {
    const [sessions, books, progress] = await Promise.all([
      loadSessions(options.dataDir),
      options.books(),
      options.progress(),
    ])
    await options.syncSettings()
    const bookById = new Map(books.map(book => [book.id, book]))
    const entries = Object.entries(sessions).sort((left, right) => (left[1].updatedAt ?? 0) - (right[1].updatedAt ?? 0))
    for (const [bookId, entry] of entries) {
      // 只看归属：reading 先由旧书的迟到写入建好时，仍要按映射补建归属。
      if (options.hasOwner(entry.sessionId)) continue
      const book = bookById.get(bookId)
      if (!book) continue
      await options.write(claimReading(entry.sessionId, book, hydratedReading(book.id, entry.updatedAt, progress)))
    }
  }

  async function refreshCompanionContexts(bookId: string): Promise<void> {
    await options.rebuildBookContexts(bookId)
    for (const [sessionId, reading] of options.readings) {
      if (reading.bookId !== bookId) continue
      try {
        await options.write({
          sessionId,
          bookId: reading.bookId,
          title: reading.title,
          chapter: reading.chapter,
          view: reading.view,
          source: reading.source,
          updatedAt: reading.updatedAt,
          reloadReading: true,
        })
      } catch {
        // A stale session must not block the undo.
      }
    }
  }

  return { ensureSessionReading, syncCompanionContexts, refreshCompanionContexts }
}
