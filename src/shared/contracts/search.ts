import type { KnowledgeSource } from './location.ts'

export const SEARCH_ENDPOINT = 'search'

export type SearchScope = 'book' | 'library'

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

export interface SearchUnreadableBook {
  bookId: string
  bookTitle: string
}

export interface SearchResult {
  matches: SearchMatch[]
  truncated: boolean
  query: string
  scope: SearchScope
  normalized: boolean
  provider: string
  chapterId?: string
  booksScanned: number
  booksTotal: number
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
  'chapterId',
  'booksScanned',
  'booksTotal',
  'unreadable',
  'unreadableBooks',
] as const
