import type { CompanionReadingRecord, ReadingContextSource } from '../../../shared/contracts/companion.ts'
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

/** Write a session's reading context while keeping its source and update time. */
export function createReadingContextWriter(deps: ReadingContextDependencies) {
  // 同一会话的写入按调用顺序串行：apply 内有 await，先发起的旧请求不能在新请求之后落盘。
  const pending = new Map<string, Promise<void>>()

  async function apply(input: CompanionContextUpdate): Promise<{ sessionId: string; characters: number }> {
    const language = (await deps.librarySettings()).workspaceLanguage ?? 'zh'
    const previous = deps.readings.get(input.sessionId)
    const normalizedView = normalizeReadingView(input.view)
    // A view belongs to one book; carrying it over would label book A's pages as book B's live position.
    const previousView = previous?.bookId === input.bookId ? previous.view : undefined
    const effectiveView = normalizedView ?? previousView
    const text = buildCompanionContext({
      bookId: input.bookId,
      bookTitle: input.title,
      chapterTitle: input.chapter,
      view: effectiveView,
      source: input.source,
      updatedAt: input.updatedAt,
      language,
      recentActions: input.bookId ? deps.recentActions(input.bookId).slice(0, 5) : [],
    })
    deps.contexts.set(input.sessionId, { text, updatedAt: Date.now(), language })
    if (deps.contexts.size > 200) {
      const oldest = [...deps.contexts.entries()]
        .sort((left, right) => left[1].updatedAt - right[1].updatedAt)
      for (const [id] of oldest.slice(0, deps.contexts.size - 200)) deps.contexts.delete(id)
    }
    if (input.bookId) {
      const bookChanged = previous?.bookId !== input.bookId
      deps.readings.set(input.sessionId, {
        bookId: input.bookId,
        title: input.title,
        chapter: input.chapter,
        ...(effectiveView ? { view: effectiveView } : {}),
        source: input.source,
        updatedAt: input.updatedAt,
      })
      if (deps.readings.size > 200) {
        const oldest = [...deps.readings.entries()]
          .sort((left, right) => left[1].updatedAt - right[1].updatedAt)
        for (const [id] of oldest.slice(0, deps.readings.size - 200)) deps.readings.delete(id)
      }
      if (bookChanged || input.refresh === true) await refreshBookContexts(deps, input.bookId)
    }
    return { sessionId: input.sessionId, characters: text.length }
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
