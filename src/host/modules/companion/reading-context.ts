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
  /** 在会话队列尾部释放阅读上下文，并标记该会话已释放，排队中的写入随后跳过。 */
  release(sessionId: string): Promise<void>
  /** 撤销释放标记：会话重新绑定到书后恢复写入。 */
  rebind(sessionId: string): void
}

/** Write a session's reading context while keeping its source and update time. */
export function createReadingContextWriter(deps: ReadingContextDependencies): ReadingContextWriter {
  // 同一会话的写入按调用顺序串行：apply 内有 await，先发起的旧请求不能在新请求之后落盘。
  const pending = new Map<string, Promise<void>>()
  // 解绑后的会话不再接收上下文：清理之后才轮到执行的 apply 直接跳过写入。
  const released = new Set<string>()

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

  async function write(input: CompanionContextUpdate): Promise<{ sessionId: string; characters: number }> {
    const language = (await deps.librarySettings()).workspaceLanguage ?? 'zh'
    // 等待设置期间会话可能已被解绑：此时不得再写回旧书的上下文。
    if (released.has(input.sessionId)) {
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
    const next = (pending.get(input.sessionId) ?? Promise.resolve()).then(() => write(input))
    track(input.sessionId, next)
    return next
  }

  function release(sessionId: string): Promise<void> {
    released.add(sessionId)
    // 先同步丢弃，调用方不必等队列排空就能看到上下文已清理。
    drop(sessionId)
    const next = (pending.get(sessionId) ?? Promise.resolve()).then(() => drop(sessionId))
    track(sessionId, next)
    return next
  }

  function rebind(sessionId: string): void {
    released.delete(sessionId)
  }

  return Object.assign(apply, { release, rebind })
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
