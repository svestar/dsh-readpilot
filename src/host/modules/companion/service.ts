import type {
  CompanionReadingRecord,
  CompanionSessionBinding,
  CompanionSettings,
  SessionBookResult,
} from '../../../shared/contracts/companion.ts'
import type { ProgressMap, Settings, WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { Book } from '../library/book.ts'
import type { HostContext } from '../../types.ts'
import { ReaderError } from '../../lib/errors.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import { buildReaderGuard } from './context.ts'
import { createReadingContextWriter, hydratedReading, refreshBookContexts as rebuildBookContexts, releaseDetachedSessions } from './reading-context.ts'
import { createCompanionSessionList } from './session-list.ts'
import { createSessionPresence } from './session-presence.ts'
import { loadSessions, saveSessions } from './session-store.ts'
import { createBlankSessionCleanup } from './workspace-sessions.ts'

export interface CompanionServiceOptions {
  dataDir: string
  ctx?: HostContext
  books(): Promise<Book[]>
  progress(): Promise<ProgressMap>
  librarySettings(): Promise<Settings>
  workspaceLanguage(): WorkspaceLanguage
  updateSettings(mutate: (current: CompanionSettings) => CompanionSettings): Promise<CompanionSettings>
  notes: { enabled(bookId: string): boolean; rebuild(bookId: string): Promise<number> }
  memory: { enabled(bookId: string): boolean; rebuild(bookId: string): Promise<number> }
  recentActions(bookId: string): Array<{ summary: string; status: string }>
  readings: Map<string, CompanionReadingRecord>
  contexts: Map<string, { text: string; updatedAt: number; language: WorkspaceLanguage }>
}

export function createCompanionService(options: CompanionServiceOptions) {
  const applyCompanionContext = createReadingContextWriter(options)
  const workspaceSessions = createBlankSessionCleanup({
    dataDir: options.dataDir,
    ctx: options.ctx,
  })
  const readOnlySessions = new Set<string>()
  const sessionList = createCompanionSessionList({
    dataDir: options.dataDir,
    ctx: options.ctx,
    books: options.books,
    librarySettings: options.librarySettings,
  })

  function archivedSessionIds(): string[] {
    const registry = options.ctx?.get('workspaceRegistry') as { archivedSessionIds?: unknown } | undefined
    const ids = registry?.archivedSessionIds
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  }
  const sessionPresence = createSessionPresence({ ctx: options.ctx, archived: archivedSessionIds })
  async function setCompanionSession({ bookId, sessionId, provisional, expectedSessionId }: any = {}): Promise<CompanionSessionBinding> {
    if (typeof bookId !== 'string' || !bookId) {
      throw new ReaderError('invalid-session', '缺少书籍 ID')
    }
    if (sessionId != null && typeof sessionId !== 'string') {
      throw new ReaderError('invalid-session', '会话 ID 必须是字符串')
    }
    const unboundBookIds: string[] = []
    const detachedSessionIds = new Set<string>()
    await enqueueWrite(`sessions:${options.dataDir}`, async () => {
      const sessions = await loadSessions(options.dataDir)
      // 条件解绑：该书已被改绑到别的会话时什么都不动，旧确认不能删掉用户刚选的映射。
      if (sessionId == null && expectedSessionId && sessions[bookId]?.sessionId !== expectedSessionId) return
      const previous = sessions[bookId]?.sessionId
      if (previous && previous !== sessionId) detachedSessionIds.add(previous)
      if (sessionId) {
        // A conversation belongs to one book at a time; moving it keeps the
        // reading context from being shared under two different books.
        for (const [otherBookId, entry] of Object.entries(sessions)) {
          if (otherBookId === bookId || entry.sessionId !== sessionId) continue
          delete sessions[otherBookId]
          unboundBookIds.push(otherBookId)
        }
        sessions[bookId] = { sessionId, updatedAt: Date.now(), ...(provisional === true ? { provisional: true } : {}) }
      } else {
        delete sessions[bookId]
      }
      await saveSessions(options.dataDir, sessions)
      releaseDetachedSessions(applyCompanionContext, readOnlySessions, sessions, detachedSessionIds)
    })
    if (sessionId) {
      if (options.readings.get(sessionId)?.bookId === bookId) await rebuildBookContexts(options, bookId)
      else {
        // 改绑也走串行通道：作废排在该会话队列里的旧书写入，并记下该会话的新归属书。
        void applyCompanionContext.rebind(sessionId, bookId)
        await ensureSessionReading(sessionId)
      }
    }
    return { bookId, sessionId: sessionId ?? null, unboundBookIds: unboundBookIds.sort() }
  }
  async function sessionAlive({ sessionId }: { sessionId?: unknown } = {}): Promise<{ sessionId: string; alive: boolean }> {
    if (typeof sessionId !== 'string' || !sessionId) throw new ReaderError('invalid-session', '会话 ID 必须是字符串')
    return { sessionId, alive: await sessionPresence.alive(sessionId) }
  }
  async function sessionBook({ sessionId }: { sessionId?: unknown } = {}): Promise<SessionBookResult | null> {
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 160) return null
    if (archivedSessionIds().includes(sessionId)) return null
    const [sessions, books, progress] = await Promise.all([
      loadSessions(options.dataDir),
      options.books(),
      options.progress(),
    ])
    let latest: { bookId: string; updatedAt: number } | null = null
    for (const [bookId, entry] of Object.entries(sessions)) {
      if (entry.sessionId !== sessionId) continue
      if (!latest || entry.updatedAt > latest.updatedAt) latest = { bookId, updatedAt: entry.updatedAt }
    }
    if (!latest) return null
    const book = books.find(candidate => candidate.id === latest!.bookId)
    if (!book) return null
    return {
      bookId: book.id,
      title: book.title,
      format: book.format,
      progress: progress[book.id] ?? null,
    }
  }

  async function setCompanionPolicy({ sessionId }: { sessionId?: unknown } = {}): Promise<{ sessionId: string; mode: string | null; applied: boolean }> {
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 160) {
      throw new ReaderError('invalid-session', '会话 ID 必须是字符串')
    }
    const sessions = options.ctx?.get('sessions')
    const session = sessions && typeof sessions.get === 'function' ? sessions.get(sessionId) : undefined
    if (!session || typeof session.append !== 'function') {
      return { sessionId, mode: null, applied: false }
    }
    if (readOnlySessions.has(sessionId)) {
      return { sessionId, mode: 'read-only', applied: false }
    }
    // Prefer the permission preset so sandbox and approval stay in sync. A raw
    // sandbox override can leave approval at `never`, which DSH reports as
    // "custom" instead of "read-only".
    const presets = options.ctx?.get('permissionPresets')
    if (presets && typeof presets.set === 'function') {
      try {
        presets.set(session, 'read-only')
        readOnlySessions.add(sessionId)
        return { sessionId, mode: 'read-only', applied: true }
      } catch {
        // Older hosts without the read-only preset fall back to the raw event.
      }
    }
    const policy = options.ctx?.get('sandboxPolicy')
    const current = policy && typeof policy.overrideOf === 'function' ? policy.overrideOf(session) : undefined
    if (current === 'read-only') {
      readOnlySessions.add(sessionId)
      return { sessionId, mode: 'read-only', applied: false }
    }
    session.append('sandbox/mode', { mode: 'read-only' })
    readOnlySessions.add(sessionId)
    return { sessionId, mode: 'read-only', applied: true }
  }

  async function setCompanionContext({ sessionId, bookId, title, chapter, view, refresh }: any = {}): Promise<{ sessionId: string; characters: number }> {
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 160) {
      throw new ReaderError('invalid-session', '会话 ID 必须是字符串')
    }
    return applyCompanionContext({
      sessionId,
      bookId: typeof bookId === 'string' ? bookId.slice(0, 128) : '',
      title: typeof title === 'string' ? title.slice(0, 300) : '',
      chapter: typeof chapter === 'string' ? chapter.slice(0, 300) : '',
      view,
      source: 'live',
      updatedAt: Date.now(),
      refresh: refresh === true,
    })
  }

  async function ensureSessionReading(sessionId: string): Promise<CompanionReadingRecord | undefined> {
    const existing = options.readings.get(sessionId)
    if (existing && existing.source !== 'session') return existing
    const [sessions, books, progress] = await Promise.all([
      loadSessions(options.dataDir),
      options.books(),
      options.progress(),
    ])
    const entries = Object.entries(sessions)
      .filter(([, entry]) => entry.sessionId === sessionId)
      .sort((left, right) => (left[1].updatedAt ?? 0) - (right[1].updatedAt ?? 0))
    const latest = entries.at(-1)
    if (!latest) return undefined
    const [bookId, session] = latest
    const book = books.find(candidate => candidate.id === bookId)
    if (!book) return undefined
    const hydrated = hydratedReading(book.id, session.updatedAt, progress)
    if (existing && hydrated.source === 'session') return existing
    await applyCompanionContext({
      sessionId: session.sessionId,
      bookId: book.id,
      title: book.title,
      chapter: hydrated.chapter,
      source: hydrated.source,
      updatedAt: hydrated.updatedAt,
      ownerBookId: book.id,
    })
    return options.readings.get(sessionId)
  }

  async function syncCompanionContexts(): Promise<void> {
    const [sessions, books, progress] = await Promise.all([
      loadSessions(options.dataDir),
      options.books(),
      options.progress(),
    ])
    await options.updateSettings(current => current)
    const bookById = new Map(books.map(book => [book.id, book]))
    const entries = Object.entries(sessions).sort((left, right) => (left[1].updatedAt ?? 0) - (right[1].updatedAt ?? 0))
    for (const [bookId, entry] of entries) {
      if (options.readings.has(entry.sessionId)) continue
      const book = bookById.get(bookId)
      if (!book) continue
      const hydrated = hydratedReading(book.id, entry.updatedAt, progress)
      await applyCompanionContext({
        sessionId: entry.sessionId,
        bookId: book.id,
        title: book.title,
        chapter: hydrated.chapter,
        source: hydrated.source,
        updatedAt: hydrated.updatedAt,
        ownerBookId: book.id,
      })
    }
  }

  function companionContextOf(sessionId: unknown): string {
    return typeof sessionId === 'string' ? options.contexts.get(sessionId)?.text ?? '' : ''
  }

  function readerGuardOf(sessionId: unknown): string {
    const context = typeof sessionId === 'string' ? options.contexts.get(sessionId) : undefined
    if (!context) return ''
    return buildReaderGuard(context.language ?? options.workspaceLanguage())
  }

  async function refreshCompanionContexts(bookId: string): Promise<void> {
    await rebuildBookContexts(options, bookId)
    for (const [sessionId, reading] of options.readings) {
      if (reading.bookId !== bookId) continue
      try {
        await applyCompanionContext({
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

  async function cleanupBlankSessions(): Promise<{ count: number }> {
    const result = await workspaceSessions.cleanupBlankSessions()
    for (const sessionId of result.sessionIds) {
      readOnlySessions.delete(sessionId)
      // 清理与写入共用会话队列：已归档会话排队中的迟到写入不会在清理后复活上下文。
      void applyCompanionContext.release(sessionId)
    }
    return { count: result.count }
  }

  async function markSessionStarted(sessionId: unknown): Promise<void> {
    if (typeof sessionId !== 'string' || !sessionId) return
    await enqueueWrite(`sessions:${options.dataDir}`, async () => {
      const sessions = await loadSessions(options.dataDir)
      let changed = false
      for (const [bookId, entry] of Object.entries(sessions)) {
        if (entry.sessionId !== sessionId || !entry.provisional) continue
        sessions[bookId] = { sessionId: entry.sessionId, updatedAt: entry.updatedAt }
        changed = true
      }
      if (changed) await saveSessions(options.dataDir, sessions)
    })
  }

  return {
    setCompanionSession,
    listCompanionSessions: sessionList.listCompanionSessions,
    sessionAlive,
    sessionBook,
    setCompanionPolicy,
    setCompanionContext,
    ensureSessionReading,
    syncCompanionContexts,
    cleanupBlankSessions,
    markSessionStarted,
    companionContextOf,
    readerGuardOf,
    refreshCompanionContexts,
  }
}
