import type { RoleBookSource } from './role.ts'

export interface SessionRecord {
  sessionId: string
  updatedAt: number
  /** A placeholder that has not received its first message yet. */
  provisional?: boolean
}

export type SessionMap = Record<string, SessionRecord>

export const COMPANION_ENDPOINTS = {
  session: 'session',
  sessionAlive: 'sessionAlive',
  sessionBook: 'sessionBook',
  companionSessions: 'companionSessions',
  cleanupBlankSessions: 'cleanupBlankSessions',
  companionPolicy: 'companionPolicy',
  companionContext: 'companionContext',
} as const

export interface CompanionSessionSummary {
  sessionId: string
  title: string
  updatedAt: number
  boundBookId: string | null
  boundBookTitle: string | null
}

export interface CompanionSessionList {
  currentSessionId: string | null
  sessions: CompanionSessionSummary[]
}

export interface CompanionSessionBinding {
  bookId: string
  sessionId: string | null
  unboundBookIds: string[]
  /** 条件绑定或解绑因该书映射已变化而未提交；缺省表示请求已生效。 */
  conflict?: boolean
  /** 冲突时宿主的实际映射（无映射为 null）；仅用于客户端对账，旧宿主可省略。 */
  currentSessionId?: string | null
}

/** `session` 请求：绑定一本书的会话，或解绑（`sessionId: null`）。 */
export interface CompanionSessionPayload {
  bookId: string
  sessionId: string | null
  /** 尚未收到第一条消息的占位会话。 */
  provisional?: boolean
  /**
   * 条件写入（绑定与解绑均可用）：字符串要求该书当前仍映射到该会话，
   * null 要求当前无映射；省略保留无条件写入语义以兼容旧客户端。
   */
  expectedSessionId?: string | null
}

export interface CompanionReadingView {
  mode?: 'paged' | 'scroll'
  /** Chapter of the visible blocks; text and reflow modes only. */
  chapterId?: string
  pageStart?: number
  pageEnd?: number
  pageTotal?: number
  chapterIndex?: number
  chapterTotal?: number
  /** 0-based block indexes currently visible in the reader. */
  visibleBlocks?: number[]
  selection?: string
  selectionBlockIndex?: number
  selectionOffset?: number
}

/** One visible block with a source locator the agent can cite. */
export interface VisibleReadingBlock {
  blockIndex: number
  locator: string
  characters: number
}

/** Text of the blocks the user can currently see, bounded by a character budget. */
export interface VisibleReadingContext {
  chapterId: string
  chapterTitle: string
  blocks: VisibleReadingBlock[]
  text: string
  characters: number
  truncated: boolean
  omittedBlocks: number
}

/** Where the session's current reading position came from. */
export type ReadingContextSource = 'live' | 'session' | 'progress'

/** Host-side record of one session's reading context. */
export interface CompanionReadingRecord {
  bookId: string
  title: string
  chapter: string
  view?: CompanionReadingView
  source: ReadingContextSource
  updatedAt: number
}

export interface SessionBookResult {
  bookId: string
  title: string
  format: string
  progress: import('./library.ts').ReadingProgress | null
}

export function normalizeReadingView(value: unknown): CompanionReadingView | undefined {
  if (!value || typeof value !== 'object') return undefined
  const source = value as Record<string, unknown>
  const view: CompanionReadingView = {}
  if (source.mode === 'paged' || source.mode === 'scroll') view.mode = source.mode
  const positive = (input: unknown): number | undefined =>
    Number.isInteger(input) && Number(input) > 0 ? Number(input) : undefined
  const nonNegative = (input: unknown): number | undefined =>
    Number.isInteger(input) && Number(input) >= 0 ? Number(input) : undefined
  const pageStart = positive(source.pageStart)
  const pageEnd = positive(source.pageEnd)
  const pageTotal = positive(source.pageTotal)
  if (pageStart !== undefined) view.pageStart = pageStart
  if (pageEnd !== undefined) view.pageEnd = pageEnd
  if (pageTotal !== undefined) view.pageTotal = pageTotal
  const chapterIndex = nonNegative(source.chapterIndex)
  const chapterTotal = positive(source.chapterTotal)
  if (chapterIndex !== undefined) view.chapterIndex = chapterIndex
  if (chapterTotal !== undefined) view.chapterTotal = chapterTotal
  if (typeof source.chapterId === 'string' && source.chapterId.trim()) {
    view.chapterId = source.chapterId.trim().slice(0, 128)
  }
  if (Array.isArray(source.visibleBlocks)) {
    const blocks = [...new Set(source.visibleBlocks
      .filter((item): item is number => Number.isInteger(item) && Number(item) >= 0))]
      .sort((left, right) => left - right)
      .slice(0, 300)
    if (blocks.length > 0) view.visibleBlocks = blocks
  }
  if (typeof source.selection === 'string' && source.selection.trim()) {
    view.selection = source.selection.trim().slice(0, 4000)
    const blockIndex = nonNegative(source.selectionBlockIndex)
    const offset = nonNegative(source.selectionOffset)
    if (blockIndex !== undefined) view.selectionBlockIndex = blockIndex
    if (offset !== undefined) view.selectionOffset = offset
  }
  return Object.keys(view).length > 0 ? view : undefined
}

export type MemoryMode = 'off' | 'on'
export type BookMemoryState = 'inherit' | 'on' | 'off'
export type BookNoteState = 'inherit' | 'on' | 'off'

export interface CompanionMemorySettings {
  mode: MemoryMode
  books: Record<string, BookMemoryState>
  /** 本书是否使用全局记忆；缺省跟随全局 mode，只影响这一本书。 */
  bookReaders?: Record<string, BookMemoryState>
}

export interface CompanionRoleSettings {
  /** Whether custom role cards may replace the default reading assistant. */
  enabled: boolean
  /** 本书角色来源覆盖；缺省（inherit）跟随全局设置。 */
  books: Record<string, RoleBookSource>
  /** 全局边界提示，缺省开启；用于书库工作区未绑书对话，并作为本书初始值。 */
  playPrompt: boolean
  /** 每本书是否注入角色声明与边界提示；缺省继承全局，只影响这一本书。 */
  playPrompts: Record<string, boolean>
}

export interface CompanionSettings {
  notes: Record<string, boolean>
  notesGlobal?: boolean
  memory: CompanionMemorySettings
  roles: CompanionRoleSettings
  autoApplyNotes: boolean
}

export const DEFAULT_COMPANION_SETTINGS: CompanionSettings = {
  notes: {},
  notesGlobal: false,
  memory: { mode: 'off', books: {} },
  roles: { enabled: true, books: {}, playPrompt: true, playPrompts: {} },
  autoApplyNotes: false,
}

/** 单本书里两张记忆卡的组合：reader 卡（全局）与 book 卡。 */
export type MemoryPreset = 'both' | 'global' | 'book' | 'none'

export function memoryPresetOf(readerActive: boolean, bookActive: boolean): MemoryPreset {
  if (readerActive) return bookActive ? 'both' : 'global'
  return bookActive ? 'book' : 'none'
}

/** A book-level choice wins even when the global default is off. */
export function effectiveNotesEnabled(settings: CompanionSettings, bookId: string): boolean {
  const value = settings.notes[bookId]
  if (value === true) return true
  if (value === false) return false
  return settings.notesGlobal === true
}

export function noteBookState(settings: CompanionSettings, bookId: string): BookNoteState {
  const value = settings.notes[bookId]
  return value === true ? 'on' : value === false ? 'off' : 'inherit'
}

/** A book-level choice wins; global memory is still gated by the global mode. */
export function effectiveMemoryState(settings: CompanionSettings, bookId: string): 'on' | 'off' {
  const state = settings.memory.books[bookId]
  if (state === 'on') return 'on'
  if (state === 'off') return 'off'
  return settings.memory.mode === 'on' ? 'on' : 'off'
}

/** The cross-book global memory follows the global mode only. */
export function memoryReaderEnabled(settings: CompanionSettings): boolean {
  return settings.memory.mode === 'on'
}

/** 本书是否使用全局记忆：本书级覆盖优先，否则跟随全局 mode。 */
export function memoryReaderEnabledForBook(settings: CompanionSettings, bookId: string): boolean {
  const state = settings.memory.bookReaders?.[bookId]
  if (state === 'on') return true
  if (state === 'off') return false
  return memoryReaderEnabled(settings)
}

/** The book card follows the effective book state. */
export function memoryBookEnabled(settings: CompanionSettings, bookId: string): boolean {
  return effectiveMemoryState(settings, bookId) === 'on'
}

/** Memory context exists when either card is active for this book. */
export function memoryContextEnabled(settings: CompanionSettings, bookId: string): boolean {
  return memoryReaderEnabledForBook(settings, bookId) || memoryBookEnabled(settings, bookId)
}
