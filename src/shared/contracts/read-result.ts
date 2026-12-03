import type { DocumentLocation, KnowledgeSource } from './location.ts'

export interface ReadRange {
  start: number
  end: number
  blockStart?: number
  blockEnd?: number
}

export interface ReadResult {
  bookId: string
  bookTitle: string
  chapterId: string
  chapterTitle: string
  offset: number
  limit: number
  text: string
  nextOffset: number
  hasMore: boolean
  locator: string
  jumpUrl: string
  source: KnowledgeSource
  range: ReadRange
  blockStart?: number
  blockEnd?: number
  nextBlock?: number | null
}

export type { DocumentLocation, KnowledgeSource }
