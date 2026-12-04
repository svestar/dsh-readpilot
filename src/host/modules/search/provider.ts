import type { SearchMatch, SearchUnreadableBook } from '../../../shared/contracts/search.ts'
import type { Book } from '../library/book.ts'
import type { BookCacheRecord } from '../reading/cache-store.ts'
import { chapterText } from '../reading/formats.ts'
import { buildReaderJumpUrl } from '../../../shared/jump-url.ts'
import { toLocator } from '../../../shared/contracts/location.ts'
import { normalizeSearchText } from './normalize.ts'

const MAX_SEARCH_PARSE_BYTES = 128 * 1024 * 1024
const MAX_SEARCH_PARSE_MS = 3000

export interface SearchProviderRequest {
  query: string
  books: readonly Book[]
  chapterId?: string
  maxResults: number
  contextBefore: number
  contextAfter: number
  normalized: boolean
  applyBudget: boolean
}

export interface SearchProviderResult {
  matches: SearchMatch[]
  limited: boolean
  unreadable: boolean
  unreadableBooks: SearchUnreadableBook[]
  scanned: number
}

/** Provider failure; set `retryable` only for transient outages. */
export class SearchProviderError extends Error {
  readonly retryable: boolean

  constructor(message: string, retryable = false) {
    super(message)
    this.name = 'SearchProviderError'
    this.retryable = retryable
  }
}

/** Pluggable retrieval backend; the default implementation is literal search. */
export interface SearchProvider {
  name: string
  search(request: SearchProviderRequest): Promise<SearchProviderResult>
}

/** Reject a provider result that would hide incomplete or malformed metadata. */
export function validateSearchProviderResult(value: unknown): SearchProviderResult {
  const result = value as Partial<SearchProviderResult> | null
  if (!result
    || typeof result !== 'object'
    || !Array.isArray(result.matches)
    || typeof result.limited !== 'boolean'
    || typeof result.unreadable !== 'boolean'
    || !Array.isArray(result.unreadableBooks)
    || !Number.isInteger(result.scanned)
    || (result.scanned as number) < 0) {
    throw new SearchProviderError('Search provider returned an invalid result shape')
  }
  return result as SearchProviderResult
}

export function createLiteralSearchProvider(
  ensureParsed: (book: Book) => Promise<BookCacheRecord>,
): SearchProvider {
  return {
    name: 'literal',
    async search(request) {
      const matches: SearchMatch[] = []
      const unreadableBooks: SearchUnreadableBook[] = []
      const wanted = request.normalized ? normalizeSearchText(request.query).text : request.query.toLowerCase()
      if (!wanted) {
        return { matches, limited: false, unreadable: false, unreadableBooks, scanned: 0 }
      }
      let limited = false
      let unreadable = false
      let scanned = 0
      let parsedBytes = 0
      const startedAt = Date.now()

      for (const book of request.books) {
        if (request.applyBudget && (
          parsedBytes + book.size > MAX_SEARCH_PARSE_BYTES
          || Date.now() - startedAt > MAX_SEARCH_PARSE_MS
        )) break
        parsedBytes += book.size
        scanned += 1
        let parsed: BookCacheRecord
        try {
          parsed = await ensureParsed(book)
        } catch {
          unreadable = true
          unreadableBooks.push({ bookId: book.id, bookTitle: book.title })
          continue
        }
        for (const chapter of parsed.chapters) {
          if (request.chapterId && chapter.id !== request.chapterId) continue
          const text = chapterText(chapter)
          const normalizedText = request.normalized ? normalizeSearchText(text) : null
          const haystack = normalizedText ? normalizedText.text : text.toLowerCase()
          let from = 0
          while (from <= haystack.length - wanted.length) {
            const index = haystack.indexOf(wanted, from)
            if (index === -1) break
            const originalStart = normalizedText ? normalizedText.starts[index] : index
            const originalEnd = normalizedText
              ? normalizedText.ends[index + wanted.length - 1]
              : index + wanted.length
            const snippetStart = Math.max(0, originalStart - request.contextBefore)
            const snippetEnd = Math.min(text.length, originalEnd + request.contextAfter)
            const jumpUrl = buildReaderJumpUrl(book.id, chapter.id, originalStart)
            matches.push({
              bookId: book.id,
              bookTitle: book.title,
              chapterId: chapter.id,
              chapterTitle: chapter.title,
              offset: originalStart,
              snippet: text.slice(snippetStart, snippetEnd).replace(/\s+/g, ' ').trim(),
              locator: toLocator({ bookId: book.id, chapterId: chapter.id, offset: originalStart }),
              jumpUrl,
              source: {
                location: { bookId: book.id, chapterId: chapter.id, offset: originalStart },
                bookTitle: book.title,
                chapterTitle: chapter.title,
                quote: text.slice(originalStart, originalEnd),
                jumpUrl,
              },
            })
            if (matches.length >= request.maxResults) {
              limited = true
              break
            }
            from = index + Math.max(wanted.length, 1)
          }
          if (matches.length >= request.maxResults) break
        }
        if (matches.length >= request.maxResults) break
      }
      return { matches, limited, unreadable, unreadableBooks, scanned }
    },
  }
}
