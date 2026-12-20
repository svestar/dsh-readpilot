import type { KnowledgeSource } from './location.ts'
import type { NoteFileKind, NoteKind } from './notes.ts'

export const SEARCH_ENDPOINT = 'search'

export type SearchScope = 'book' | 'library'
export type SearchTarget = 'text' | 'annotations' | 'notes' | 'metadata'
/** Literal is the default; semantic modes are experimental and opt-in per search. */
export type SearchMode = 'literal' | 'hybrid' | 'semantic'

export interface SearchMatch {
  bookId: string
  bookTitle: string
  chapterId: string
  chapterTitle: string
  offset: number
  snippet: string
  locator: string
  jumpUrl: string
  source: KnowledgeSource
}

export interface TextSearchHit extends SearchMatch {
  kind: 'text'
}

export interface AnnotationSearchHit {
  kind: 'annotation'
  noteId: string
  noteKind: NoteKind
  bookId: string
  bookTitle: string
  chapterId: string
  chapterTitle?: string
  quote: string
  note: string
  snippet: string
  locator?: string
  jumpUrl?: string
  source: KnowledgeSource
}

export interface LongNoteSearchHit {
  kind: 'note'
  noteId: string
  noteKind: NoteFileKind
  bookId: string
  bookTitle: string
  title: string
  path: string
  snippet: string
}

export type MetadataSearchField = 'title' | 'author' | 'tag'

export interface MetadataSearchHit {
  kind: 'metadata'
  bookId: string
  bookTitle: string
  field: MetadataSearchField
  value: string
  snippet: string
}

export type LocalSkippedReason =
  | 'notes-read-failed'
  | 'long-notes-read-failed'
  | 'long-note-read-failed'
  | 'metadata-parse-failed'
  | 'annotation-source-parse-failed'
  | 'library-meta-read-failed'

export interface LocalSkippedSource {
  bookId: string
  bookTitle: string
  reason: LocalSkippedReason
  noteId?: string
}

export type SearchHit = TextSearchHit | AnnotationSearchHit | LongNoteSearchHit | MetadataSearchHit

export interface SearchUnreadableBook {
  bookId: string
  bookTitle: string
}

export interface SearchFallback {
  /** Provider that failed or degraded, e.g. `semantic`; any non-blank provider name is accepted. */
  from: string
  /** Why the fallback ran, for tool results and diagnostics. */
  reason: string
  /**
   * `unavailable` 表示 provider 初始化失败或可重试异常导致整体回退；
   * `partial` 表示 provider 成功返回但自报部分降级。省略时客户端按 `partial` 处理。
   */
  cause?: 'unavailable' | 'partial'
}

export interface SearchResult {
  matches: SearchHit[]
  truncated: boolean
  query: string
  scope: SearchScope
  normalized: boolean
  /**
   * 实际产生正文结果的 provider：任何声明 `degradesToLiteral` 并自报 `fallback` 的
   * provider（含自定义）都改标为 `literal`；未声明该标记的自定义 provider 保留自身名称。
   */
  provider: string
  /** 由实际 provider 映射；声明 `degradesToLiteral` 的 provider 降级后为 `literal`。 */
  mode: SearchMode
  fallback?: SearchFallback
  chapterId?: string
  targets: SearchTarget[]
  offset: number
  booksScanned: number
  booksTotal: number
  localBooksScanned?: number
  localBooksTotal?: number
  localTruncated?: boolean
  localSkipped?: LocalSkippedSource[]
  unreadable: boolean
  unreadableBooks: SearchUnreadableBook[]
}

export const SEARCH_RESULT_KEYS = [
  'matches',
  'truncated',
  'query',
  'scope',
  'normalized',
  'provider',
  'mode',
  'fallback',
  'chapterId',
  'targets',
  'offset',
  'booksScanned',
  'booksTotal',
  'localBooksScanned',
  'localBooksTotal',
  'localTruncated',
  'localSkipped',
  'unreadable',
  'unreadableBooks',
] as const
