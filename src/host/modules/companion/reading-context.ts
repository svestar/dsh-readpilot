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
 * 释放与写入走同一串行通道，排队中的迟到写入不会在清理后复活上下文。
 */
export function releaseDetachedSessions(
  writer: Pick<ReadingContextWriter, 'release'>,
  readOnlySessions: Set<string>,
  sessions: SessionMap,
  detached: Iterable<string>,
): void {
  const bound = new Set(Object.values(sessions).map(entry => entry.sessionId))
  for (const sessionId of detached) {
    if (bound.has(sessionId)) continue
    readOnlySessions.delete(sessionId)
    void writer.release(sessionId)
  }
}

export interface ReadingContextWriter {
  /** 排队写入一个会话的阅读上下文；同一会话按调用顺序执行。 */
  (input: CompanionContextUpdate): Promise<{ sessionId: string; characters: number }>
  /** 在会话队列尾部释放阅读上下文，并递增该会话的代次，排队中的写入随后跳过。 */
  release(sessionId: string): Promise<void>
}

/** 已释放会话保留的代次条目上限；超出后淘汰最早的条目，迟到写入仍因代次不符被丢弃。 */
export const RELEASED_SESSION_LIMIT = 200

/** Write a session's reading context while keeping its source and update time. */
export function createReadingContextWriter(deps: ReadingContextDependencies): ReadingContextWriter {
  // 同一会话的写入按调用顺序串行：apply 内有 await，先发起的旧请求不能在新请求之后落盘。
  const pending = new Map<string, Promise<void>>()
  // 解绑、改绑与清理空白会话都递增会话代次。写入在入队时捕获代次，执行时不一致就丢弃，
  // 于是改绑后旧书的迟到写入不会落到新书上；代次只增不清，重新绑定无需额外放行。
  const generations = new Map<string, number>()

  function track(sessionId: string, next: Promise<unknown>): void {
    const tail = next.then(() => undefined, () => undefined)
    pending.set(sessionId, tail)
    void tail.then(() => {
      if (pending.get(sessionId) === tail) pending.delete(sessionId)
    })
  }

  function drop(sessionId: string): void {
    deps.readings.delete(sessionId)
    deps.contexts.delete(sessionId)
  }

  /** 只保留最近的释放记录；条目被淘汰的会话按代次不符丢弃迟到写入。 */
  function forgetOldGenerations(): void {
    for (const sessionId of generations.keys()) {
      if (generations.size <= RELEASED_SESSION_LIMIT) return
      generations.delete(sessionId)
    }
  }

  async function write(
    input: CompanionContextUpdate,
    generation: number | undefined,
  ): Promise<{ sessionId: string; characters: number }> {
    const language = (await deps.librarySettings()).workspaceLanguage ?? 'zh'
    // 等待设置期间会话可能已被解绑、改绑或清理：代次对不上（含条目已被淘汰）时丢弃。
    if (generations.get(input.sessionId) !== generation) {
      return { sessionId: input.sessionId, characters: deps.contexts.get(input.sessionId)?.text.length ?? 0 }
    }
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

  function apply(input: CompanionContextUpdate): Promise<{ sessionId: string; characters: number }> {
    const generation = generations.get(input.sessionId)
    const next = (pending.get(input.sessionId) ?? Promise.resolve()).then(() => write(input, generation))
    track(input.sessionId, next)
    return next
  }

  function release(sessionId: string): Promise<void> {
    // 代次递增后重新插入，淘汰顺序按最近一次释放排。
    const generation = (generations.get(sessionId) ?? 0) + 1
    generations.delete(sessionId)
    generations.set(sessionId, generation)
    forgetOldGenerations()
    // 先同步丢弃，调用方不必等队列排空就能看到上下文已清理。
    drop(sessionId)
    const next = (pending.get(sessionId) ?? Promise.resolve()).then(() => drop(sessionId))
    track(sessionId, next)
    return next
  }

  return Object.assign(apply, { release })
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
