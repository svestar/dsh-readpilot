import type { CompanionReadingRecord, ReadingContextSource, SessionMap } from '../../../shared/contracts/companion.ts'
import { normalizeReadingView } from '../../../shared/contracts/companion.ts'
import type { ProgressMap, Settings, WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { buildCompanionContext } from './context.ts'

export interface CompanionContextUpdate {
  sessionId: string
  bookId: string
  title: string
  chapter: string
  view?: unknown
  source: ReadingContextSource
  updatedAt: number
  /** 显式要求刷新该书的笔记与记忆上下文（打开书、切换会话或开关时）。 */
  refresh?: boolean
  /** 排队执行时重新读取该会话的最新阅读位置，快照过期或已换书时跳过。 */
  reloadReading?: boolean
}

export interface ReadingContextDependencies {
  readings: Map<string, CompanionReadingRecord>
  contexts: Map<string, { text: string; updatedAt: number; language: WorkspaceLanguage }>
  librarySettings(): Promise<Settings>
  recentActions(bookId: string): Array<{ summary: string; status: string }>
  notes: { enabled(bookId: string): boolean; rebuild(bookId: string): Promise<number> }
  memory: { enabled(bookId: string): boolean; rebuild(bookId: string): Promise<number> }
}

/** Rebuild the cached notes and memory contexts of one book when their switches are on. */
export async function refreshBookContexts(
  deps: Pick<ReadingContextDependencies, 'notes' | 'memory'>,
  bookId: string,
): Promise<void> {
  if (!bookId) return
  const rebuilds: Array<Promise<unknown>> = []
  if (deps.notes.enabled(bookId)) rebuilds.push(deps.notes.rebuild(bookId))
  if (deps.memory.enabled(bookId)) rebuilds.push(deps.memory.rebuild(bookId))
  await Promise.all(rebuilds)
}

/**
 * 解绑或改绑后，不再属于任何书的会话要丢掉阅读上下文与只读缓存；
 * 仍被其他书引用的会话保留，避免影响它在新书下的对话。
 */
export function releaseDetachedSessions(
  deps: Pick<ReadingContextDependencies, 'readings' | 'contexts'>,
  readOnlySessions: Set<string>,
  sessions: SessionMap,
  detached: Iterable<string>,
): void {
  const bound = new Set(Object.values(sessions).map(entry => entry.sessionId))
  for (const sessionId of detached) {
    if (bound.has(sessionId)) continue
    deps.readings.delete(sessionId)
    deps.contexts.delete(sessionId)
    readOnlySessions.delete(sessionId)
  }
}

/** Write a session's reading context while keeping its source and update time. */
export function createReadingContextWriter(deps: ReadingContextDependencies) {
  // 同一会话的写入按调用顺序串行：apply 内有 await，先发起的旧请求不能在新请求之后落盘。
  const pending = new Map<string, Promise<void>>()

  async function apply(input: CompanionContextUpdate): Promise<{ sessionId: string; characters: number }> {
    const language = (await deps.librarySettings()).workspaceLanguage ?? 'zh'
    let effective = input
    if (input.reloadReading === true) {
      const latest = deps.readings.get(input.sessionId)
      if (!latest || latest.bookId !== input.bookId) {
        return { sessionId: input.sessionId, characters: deps.contexts.get(input.sessionId)?.text.length ?? 0 }
      }
      effective = { ...input, title: latest.title, chapter: latest.chapter, view: latest.view, source: latest.source, updatedAt: latest.updatedAt }
    }
    const previous = deps.readings.get(effective.sessionId)
    const normalizedView = normalizeReadingView(effective.view)
    // A view belongs to one book; carrying it over would label book A's pages as book B's live position.
    const previousView = previous?.bookId === effective.bookId ? previous.view : undefined
    const effectiveView = normalizedView ?? previousView
    const text = buildCompanionContext({
      bookId: effective.bookId,
      bookTitle: effective.title,
      chapterTitle: effective.chapter,
      view: effectiveView,
      source: effective.source,
      updatedAt: effective.updatedAt,
      language,
      recentActions: effective.bookId ? deps.recentActions(effective.bookId).slice(0, 5) : [],
    })
    deps.contexts.set(effective.sessionId, { text, updatedAt: Date.now(), language })
    if (deps.contexts.size > 200) {
      const oldest = [...deps.contexts.entries()]
        .sort((left, right) => left[1].updatedAt - right[1].updatedAt)
      for (const [id] of oldest.slice(0, deps.contexts.size - 200)) deps.contexts.delete(id)
    }
    if (effective.bookId) {
      const bookChanged = previous?.bookId !== effective.bookId
      deps.readings.set(effective.sessionId, {
        bookId: effective.bookId,
        title: effective.title,
        chapter: effective.chapter,
        ...(effectiveView ? { view: effectiveView } : {}),
        source: effective.source,
        updatedAt: effective.updatedAt,
      })
      if (deps.readings.size > 200) {
        const oldest = [...deps.readings.entries()]
          .sort((left, right) => left[1].updatedAt - right[1].updatedAt)
        for (const [id] of oldest.slice(0, deps.readings.size - 200)) deps.readings.delete(id)
      }
      if (bookChanged || effective.refresh === true) await refreshBookContexts(deps, effective.bookId)
    }
    return { sessionId: effective.sessionId, characters: text.length }
  }

  return function applyCompanionContext(input: CompanionContextUpdate): Promise<{ sessionId: string; characters: number }> {
    const previous = pending.get(input.sessionId) ?? Promise.resolve()
    const next = previous.then(() => apply(input))
    const tail = next.then(() => undefined, () => undefined)
    pending.set(input.sessionId, tail)
    void tail.then(() => {
      if (pending.get(input.sessionId) === tail) pending.delete(input.sessionId)
    })
    return next
  }
}

/** Derive a hydrated reading position from the session map and saved progress. */
export function hydratedReading(
  bookId: string,
  sessionUpdatedAt: number | undefined,
  progress: ProgressMap,
): { chapter: string; source: ReadingContextSource; updatedAt: number } {
  const entry = progress[bookId]
  return {
    chapter: entry?.chapterTitle ?? '',
    source: entry ? 'progress' : 'session',
    updatedAt: entry?.updatedAt ?? sessionUpdatedAt ?? Date.now(),
  }
}
