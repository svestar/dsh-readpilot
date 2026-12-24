import type {
  BookNoteState,
  BookWithProgress,
  ChapterContent,
  OpenBook,
  OpenResult,
  OutlineItem,
  PageViewResult,
  ReaderState,
  SearchHit,
  SearchMatch,
  SearchMode,
  SearchTarget,
  TocItem,
} from '../../shared/contracts/index.ts'
import type { MemoryPreset } from '../../shared/contracts/companion.ts'
import type { RoleSource } from '../../shared/contracts/role.ts'
import type {
  NoteDraftRecord,
  NoteFileRecord,
  NoteHistoryEntry,
  NoteRecord,
} from '../../shared/contracts/notes.ts'

export type { CallRpc } from '../types.ts'

export type TextFn = (key: string) => string

export interface MutableRef<T> {
  current: T | null
}

export type ClientBook = BookWithProgress
export type Snapshot = ReaderState
export type { TocItem, OutlineItem, OpenBook, ChapterContent, PageViewResult, SearchMatch, SearchHit, SearchTarget }
export type BookDetail = OpenResult
export type BookContent = ChapterContent
export type PageView = PageViewResult

export type Screen =
  | { kind: 'library' }
  | { kind: 'setup' }
  | { kind: 'unsupported'; book: OpenBook }
  | { kind: 'book'; detail: BookDetail; content: BookContent }

export interface Selection {
  text: string
  blockIndex: number | null
  offset: number
  x: number
  y: number
  /** PDF double-page selection may come from the right page's chapter. */
  chapterId?: string
  /** 选区落在译文节点内或与译文节点相交，不能建正文批注/划线。 */
  translated?: boolean
}

export interface VisualPdf {
  kind: 'pdf'
  page: number
  scale: number
}

export interface VisualEpub {
  kind: 'epub'
  href: string
}

export type Visual = VisualPdf | VisualEpub

export type Note = NoteRecord
export type LongNote = NoteFileRecord
export type LongNoteHistory = NoteHistoryEntry
export type NoteDraft = NoteDraftRecord

export interface NoteContextToggle {
  enabled: boolean
  busy: boolean
  global: boolean
  state: BookNoteState
  setGlobal: (enabled: boolean) => Promise<void>
  setBookState: (state: BookNoteState) => Promise<void>
}

export interface NoteAutoApplyToggle {
  enabled: boolean
  busy: boolean
  toggle: () => void
}

export interface CompanionFeatureSummary {
  notes?: boolean
  memory?: MemoryPreset
  role?: RoleSource
}

export interface NoteEditor {
  bookId: string
  noteId?: string
  kind: string
  chapterId: string
  blockIndex: number
  offset: number
  quote: string
  quotePrefix?: string
  quoteSuffix?: string
  textHash?: string
  start?: number
  end?: number
  blockHash?: string
}

export interface NoteRef {
  id: string
  bookId?: string | null
}

export interface SearchResults {
  /** 产生这批结果时使用的查询词，跳转高亮以它为准。 */
  query: string
  matches: SearchHit[]
  truncated: boolean
  resultCapped: boolean
  scanIncomplete: boolean
  provider: string
  mode: SearchMode
  fallbackFrom?: string
  /** 降级原因：`unavailable` 为 provider 整体不可用，`partial` 为返回部分结果。 */
  fallbackCause?: 'unavailable' | 'partial'
  textBooksScanned: number
  textBooksTotal: number
  localBooksScanned: number
  localBooksTotal: number
  unreadable: boolean
  localTruncated: boolean
  localSkipped: number
}

export interface SearchHighlight {
  query: string
  chapterId: string
  offset?: number
}

export interface ChatMessage {
  key: string
  role: 'user' | 'assistant'
  text: string
}

export interface SelectTarget {
  blockIndex?: number
  /** 块内字符偏移，用于跳到批注引文而不是块首。 */
  blockOffset?: number
  offset?: number
  flash?: boolean
}

/** Composer actions the host exposes to session-scoped slot bodies. */
export interface ComposerInputActions {
  insertQuote?: (text: string) => boolean
  setDraft?: (text: string) => void
}

export type SelectChapter = (bookId: string, chapterId: string, target?: SelectTarget) => Promise<boolean>

export interface PendingScroll {
  chapterId: string
  blockIndex: number | null
  blockOffset: number | null
  flash: boolean
}
