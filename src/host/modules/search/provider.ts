import type { SearchFallback, SearchMatch, SearchMode, SearchUnreadableBook } from '../../../shared/contracts/search.ts'
import type { Book } from '../library/book.ts'
import type { BookCacheRecord } from '../reading/cache-store.ts'
import { chapterText } from '../reading/formats.ts'
import { buildReaderJumpUrl } from '../../../shared/jump-url.ts'
import { buildKnowledgeSource, toLocator } from '../../../shared/contracts/location.ts'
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
  /** Set when a composite provider degraded to partial results, e.g. hybrid falling back to literal. */
  fallback?: SearchFallback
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
  /**
   * Set when the provider's own `fallback` means the matches came from the built-in
   * literal provider. Any provider with this flag, custom ones included, is relabelled
   * `literal`/`literal` on fallback; providers without it keep their own name and mode.
   */
  degradesToLiteral?: boolean
  search(request: SearchProviderRequest): Promise<SearchProviderResult>
}

export function modeOfProvider(provider: Pick<SearchProvider, 'name'>): SearchMode {
  if (provider.name === 'hybrid') return 'hybrid'
  if (provider.name === 'semantic') return 'semantic'
  return 'literal'
}

function invalid(reason: string): never {
  throw new SearchProviderError(`Search provider returned ${reason}`)
}

function recordOf(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    invalid(`${path} must be an object`)
  }
  return value as Record<string, unknown>
}

function stringField(record: Record<string, unknown>, key: string, path: string, allowEmpty = false): string {
  const value = record[key]
  if (typeof value !== 'string' || (!allowEmpty && value.length === 0)) {
    invalid(`${path}.${key} must be a${allowEmpty ? '' : ' non-empty'} string`)
  }
  return value as string
}

function optionalString(record: Record<string, unknown>, key: string, path: string): string | undefined {
  const value = record[key]
  if (value !== undefined && typeof value !== 'string') invalid(`${path}.${key} must be a string`)
  return value as string | undefined
}

function integerField(record: Record<string, unknown>, key: string, path: string): number {
  const value = record[key]
  if (!Number.isInteger(value) || (value as number) < 0) {
    invalid(`${path}.${key} must be a non-negative integer`)
  }
  return value as number
}

function optionalInteger(record: Record<string, unknown>, key: string, path: string): void {
  const value = record[key]
  if (value !== undefined && (!Number.isInteger(value) || (value as number) < 0)) {
    invalid(`${path}.${key} must be a non-negative integer`)
  }
}

function validateMatch(
  value: unknown,
  index: number,
  request: SearchProviderRequest,
  requestedBookIds: ReadonlySet<string>,
): void {
  const path = `matches[${index}]`
  const match = recordOf(value, path)
  const bookId = stringField(match, 'bookId', path)
  const chapterId = stringField(match, 'chapterId', path)
  const offset = integerField(match, 'offset', path)
  const bookTitle = stringField(match, 'bookTitle', path)
  const chapterTitle = stringField(match, 'chapterTitle', path)
  stringField(match, 'snippet', path, true)
  stringField(match, 'locator', path)
  const jumpUrl = stringField(match, 'jumpUrl', path)
  if (!requestedBookIds.has(bookId)) invalid(`${path}.bookId is outside the requested scope`)
  if (request.chapterId && chapterId !== request.chapterId) {
    invalid(`${path}.chapterId is outside the requested chapter`)
  }
  const source = recordOf(match.source, `${path}.source`)
  const location = recordOf(source.location, `${path}.source.location`)
  if (stringField(location, 'bookId', `${path}.source.location`) !== bookId
    || stringField(location, 'chapterId', `${path}.source.location`) !== chapterId
    || integerField(location, 'offset', `${path}.source.location`) !== offset) {
    invalid(`${path}.source.location must match the match`)
  }
  if (stringField(source, 'bookTitle', `${path}.source`) !== bookTitle) {
    invalid(`${path}.source.bookTitle must match the match`)
  }
  const sourceChapterTitle = optionalString(source, 'chapterTitle', `${path}.source`)
  if (sourceChapterTitle !== undefined && sourceChapterTitle !== chapterTitle) {
    invalid(`${path}.source.chapterTitle must match the match`)
  }
  const sourceJumpUrl = optionalString(source, 'jumpUrl', `${path}.source`)
  if (sourceJumpUrl !== undefined && sourceJumpUrl !== jumpUrl) {
    invalid(`${path}.source.jumpUrl must match the match`)
  }
  const sourceLocator = optionalString(source, 'locator', `${path}.source`)
  if (sourceLocator !== undefined && sourceLocator !== toLocator({ bookId, chapterId, offset })) {
    invalid(`${path}.source.locator must match the match`)
  }
  const quote = optionalString(source, 'quote', `${path}.source`)
  if (quote !== undefined && quote.trim().length === 0) invalid(`${path}.source.quote must not be blank`)
  optionalInteger(location, 'page', `${path}.source.location`)
  optionalInteger(location, 'blockIndex', `${path}.source.location`)
  optionalString(location, 'quote', `${path}.source.location`)
  optionalString(location, 'contentVersion', `${path}.source.location`)
}

function validateUnreadableBook(value: unknown, index: number, requestedBookIds: ReadonlySet<string>): void {
  const path = `unreadableBooks[${index}]`
  const book = recordOf(value, path)
  const bookId = stringField(book, 'bookId', path)
  stringField(book, 'bookTitle', path)
  if (!requestedBookIds.has(bookId)) invalid(`${path}.bookId is outside the requested scope`)
}

function validateFallback(record: Record<string, unknown>): void {
  if (record.fallback === undefined) return
  const path = 'result.fallback'
  const fallback = recordOf(record.fallback, path)
  const from = stringField(fallback, 'from', path)
  if (from.trim().length === 0) invalid(`${path}.from must not be blank`)
  stringField(fallback, 'reason', path, true)
  const cause = fallback.cause
  if (cause !== undefined && cause !== 'unavailable' && cause !== 'partial') {
    invalid(`${path}.cause must be unavailable or partial`)
  }
}

/** Reject a provider result that would hide incomplete or malformed metadata. */
export function validateSearchProviderResult(
  value: unknown,
  request: SearchProviderRequest,
): SearchProviderResult {
  const result = recordOf(value, 'result')
  if (!Array.isArray(result.matches)
    || typeof result.limited !== 'boolean'
    || typeof result.unreadable !== 'boolean'
    || !Array.isArray(result.unreadableBooks)
    || !Number.isInteger(result.scanned)
    || (result.scanned as number) < 0) {
    invalid('an invalid result shape')
  }
  const matches = result.matches as unknown[]
  if (matches.length > request.maxResults || (result.scanned as number) > request.books.length) {
    invalid('more matches or scanned books than requested')
  }
  if (result.unreadable !== ((result.unreadableBooks as unknown[]).length > 0)) {
    invalid('unreadable must match unreadableBooks')
  }
  validateFallback(result)
  const requestedBookIds = new Set(request.books.map(book => book.id))
  matches.forEach((match, index) => validateMatch(match, index, request, requestedBookIds))
  ;(result.unreadableBooks as unknown[]).forEach((book, index) => validateUnreadableBook(book, index, requestedBookIds))
  return result as unknown as SearchProviderResult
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
            if (matches.length >= request.maxResults) {
              limited = true
              break
            }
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
              source: buildKnowledgeSource({
                location: { bookId: book.id, chapterId: chapter.id, offset: originalStart },
                bookTitle: book.title,
                chapterTitle: chapter.title,
                quote: text.slice(originalStart, originalEnd),
                jumpUrl,
              }),
            })
            from = index + Math.max(wanted.length, 1)
          }
          if (limited) break
        }
        if (limited) break
      }
      return { matches, limited, unreadable, unreadableBooks, scanned }
    },
  }
}
