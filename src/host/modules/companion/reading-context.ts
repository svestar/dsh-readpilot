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
  /**
   * 权威归属：启动补建与首次写入时来自 sessions 映射。
   * 内存里还没有该会话的阅读位置，也要先记下归属，否则旧书的迟到写入会被当成首写放行。
   * 认领在写入队列内对照最新映射完成，改绑后过期的快照不能把归属抢回来。
   */
  ownerBookId?: string
}

export interface ReadingContextDependencies {
  readings: Map<string, CompanionReadingRecord>
  contexts: Map<string, { text: string; updatedAt: number; language: WorkspaceLanguage }>
  librarySettings(): Promise<Settings>
  recentActions(bookId: string): Array<{ summary: string; status: string }>
  notes: { enabled(bookId: string): boolean; rebuild(bookId: string): Promise<number> }
  memory: { enabled(bookId: string): boolean; rebuild(bookId: string): Promise<number> }
  /** 队列内读取该会话当前的归属书（sessions 映射的最新值）；缺省按调用方快照认领。 */
  claimOwner?(sessionId: string): Promise<string | undefined>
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
  /** 在会话队列尾部释放阅读上下文并关闭该会话：排队中与之后入队的写入都不再生效，直到重新绑定。 */
  release(sessionId: string): Promise<void>
  /** 改绑前作废旧书的写入：递增代次并记下会话新的归属书，随后只有该书的写入生效。 */
  rebind(sessionId: string, bookId?: string): Promise<void>
  /** 该会话是否已认领归属书：补建据此判断要不要补建，不能只看有没有 reading。 */
  hasOwner(sessionId: string): boolean
}

/** 会话代次表的上限；超出后回收最旧的条目，但不回收还有排队写入的会话。 */
export const RELEASED_SESSION_LIMIT = 200

interface SessionWriting {
  /** 全局单调代次，永不复用：条目被回收后旧值也不会重新匹配。 */
  generation: number
  /** 已释放且未重新绑定：其间入队的写入同样丢弃，清理后迟到写入不会复活上下文。 */
  closed: boolean
  /** 改绑后会话归属的书：其他书的请求（含改绑前发出、改绑后才入队的）一律丢弃。 */
  boundBookId?: string
}

/** Write a session's reading context while keeping its source and update time. */
export function createReadingContextWriter(deps: ReadingContextDependencies): ReadingContextWriter {
  // 同一会话的写入按调用顺序串行：apply 内有 await，先发起的旧请求不能在新请求之后落盘。
  const pending = new Map<string, Promise<void>>()
  // 解绑、改绑与清理空白会话都换代次。写入在入队时捕获代次，执行时不一致就丢弃，
  // 于是改绑后旧书的迟到写入不会落到新书上；代次取自全局单调计数器，条目被回收也不复用旧值。
  const sessions = new Map<string, SessionWriting>()
  let lastGeneration = 0

  function entryOf(sessionId: string): SessionWriting {
    const existing = sessions.get(sessionId)
    if (existing) return existing
    lastGeneration += 1
    const created: SessionWriting = { generation: lastGeneration, closed: false }
    sessions.set(sessionId, created)
    return created
  }

  function track(sessionId: string, next: Promise<unknown>): void {
    const tail = next.then(() => undefined, () => undefined)
    pending.set(sessionId, tail)
    void tail.then(() => {
      if (pending.get(sessionId) !== tail) return
      pending.delete(sessionId)
      forgetOldGenerations()
    })
  }

  function drop(sessionId: string): void {
    deps.readings.delete(sessionId)
    deps.contexts.delete(sessionId)
  }

  function dropped(input: CompanionContextUpdate): { sessionId: string; characters: number } {
    return { sessionId: input.sessionId, characters: deps.contexts.get(input.sessionId)?.text.length ?? 0 }
  }

  /** 只回收没有排队写入的条目：排队写入还要用条目比对代次，提前回收会误丢合法写入。 */
  function forgetOldGenerations(): void {
    if (sessions.size <= RELEASED_SESSION_LIMIT) return
    const recyclable = [...sessions.entries()]
      .filter(([sessionId]) => !pending.has(sessionId))
      .sort((left, right) => left[1].generation - right[1].generation)
    for (const [sessionId] of recyclable) {
      if (sessions.size <= RELEASED_SESSION_LIMIT) return
      sessions.delete(sessionId)
    }
  }

  /** 入队时的代次与当前归属是否仍允许这条写入；返回条目供认领归属。 */
  function admitted(input: CompanionContextUpdate, generation: number): SessionWriting | undefined {
    // 等待设置期间会话可能已被释放、改绑或条目已被回收：代次对不上时丢弃迟到写入。
    const entry = sessions.get(input.sessionId)
    if (!entry || entry.generation !== generation) return undefined
    // 释放后未重新绑定：入队更晚的写入同样不能复活上下文与阅读位置。
    if (entry.closed) return undefined
    // 会话已归属另一本书：晚于改绑才入队的旧书请求也要丢弃，避免旧书覆盖新书。
    // 只认当前归属，多本书依次改绑后更早的书同样被挡住。
    if (entry.boundBookId !== undefined && entry.boundBookId !== input.bookId) return undefined
    return entry
  }

  async function write(
    input: CompanionContextUpdate,
    generation: number,
  ): Promise<{ sessionId: string; characters: number }> {
    const language = (await deps.librarySettings()).workspaceLanguage ?? 'zh'
    let entry = admitted(input, generation)
    if (!entry) return dropped(input)
    if (input.ownerBookId !== undefined) {
      // 归属对照最新 sessions 映射认领：改绑后恢复的旧快照不能再把会话抢回去。
      const owner = deps.claimOwner ? await deps.claimOwner(input.sessionId) : input.ownerBookId
      entry = admitted(input, generation)
      if (!entry) return dropped(input)
      // 映射已不再指向本书：这条补建属于过期快照，连阅读位置一起作废，也不改已有归属。
      if (!owner || owner !== input.bookId) return dropped(input)
      entry.boundBookId = owner
    }
    let effective = input
    if (input.reloadReading === true) {
      const latest = deps.readings.get(input.sessionId)
      if (!latest || latest.bookId !== input.bookId) return dropped(input)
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
    // 新写入前顺手回收：被回收的会话按新代次重新开始，避免关闭状态跟着进程无限累积。
    forgetOldGenerations()
    const entry = entryOf(input.sessionId)
    // 归属不在这里落地：认领要看最新 sessions 映射，放到队列内的 write 里做。
    const next = (pending.get(input.sessionId) ?? Promise.resolve()).then(() => write(input, entry.generation))
    track(input.sessionId, next)
    return next
  }

  /** 换代次并排空该会话；释放会关闭会话，改绑后仍允许该会话归属书的写入。 */
  function resign(sessionId: string, closed: boolean, bookId?: string): Promise<void> {
    lastGeneration += 1
    // 归属直接来自调用方：内存里还没有 reading 时也要记住，否则第一次旧书请求就放行。
    sessions.set(sessionId, { generation: lastGeneration, closed, ...(bookId ? { boundBookId: bookId } : {}) })
    // 先同步丢弃，调用方不必等队列排空就能看到上下文已清理。
    drop(sessionId)
    const next = (pending.get(sessionId) ?? Promise.resolve()).then(() => drop(sessionId))
    track(sessionId, next)
    return next
  }

  return Object.assign(apply, {
    release: (sessionId: string) => resign(sessionId, true),
    rebind: (sessionId: string, bookId?: string) => resign(sessionId, false, bookId),
    hasOwner: (sessionId: string) => sessions.get(sessionId)?.boundBookId !== undefined,
  })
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
