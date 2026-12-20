import type {
  AnnotationSearchHit,
  LocalSkippedSource,
  LongNoteSearchHit,
  MetadataSearchHit,
  SearchFallback,
  SearchHit,
  SearchMode,
  SearchResult,
  SearchScope,
} from '../../../shared/contracts/search.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { Book } from '../library/book.ts'
import type { BookCacheRecord } from '../reading/cache-store.ts'
import { chapterNotFound, findChapterByKey } from '../reading/chapter-key.ts'
import { ReaderError, errorRetryable } from '../../lib/errors.ts'
import { normalizeSearchText } from './normalize.ts'
import { createLiteralSearchProvider, modeOfProvider, validateSearchProviderResult, type SearchProvider, type SearchProviderRequest, type SearchProviderResult } from './provider.ts'
import { providerFailure, providerInitFailure } from './failure.ts'
import { searchAnnotations, searchLongNotes, searchMetadata } from './local-sources.ts'
import type { LocalSearchSources, ParsedBookLookup } from './local-sources.ts'
import { MAX_SEARCH_RESULTS, searchOffset, searchTargets } from './params.ts'

const MAX_SEARCH_BOOKS = 20
const DEFAULT_CONTEXT_CHARS = 180
const MAX_CONTEXT_CHARS = 2000

export interface SearchDependencies {
  resolveBook(bookId: unknown): Promise<Book>
  libraryBooks(): Promise<Book[]>
  ensureParsed(book: Book): Promise<BookCacheRecord>
  workspaceLanguage?(): WorkspaceLanguage
  provider?: SearchProvider
  /** Pick the provider for one request; overrides `provider` when given. */
  providerFor?(mode: SearchMode): Promise<SearchProvider>
  local?: LocalSearchSources
}

function positiveInteger(value: unknown, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(numeric) && numeric > 0 ? Math.floor(numeric) : fallback
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(Math.max(Math.floor(numeric), min), max)
}

function localized(language: WorkspaceLanguage, zh: string, en: string): string {
  return language === 'en' ? en : zh
}

export function createSearch({
  resolveBook,
  libraryBooks,
  ensureParsed,
  workspaceLanguage = () => 'zh',
  provider,
  providerFor,
  local,
}: SearchDependencies) {
  const literalFallback = createLiteralSearchProvider(ensureParsed)
  const fallback = provider ?? literalFallback
  const providerForRequest = providerFor ?? (async () => fallback)

  return async function search({
    bookId,
    query,
    limit,
    scope,
    chapter,
    contextChars,
    normalized,
    targets,
    offset,
    mode: requestedMode,
  }: any = {}): Promise<SearchResult> {
    const language = workspaceLanguage()
    const mode: SearchMode = requestedMode === undefined ? 'literal' : requestedMode
    if (mode !== 'literal' && mode !== 'hybrid' && mode !== 'semantic') {
      throw new ReaderError(
        'invalid-search-mode',
        localized(language, '检索模式无效', 'Search mode must be literal, hybrid or semantic'),
      )
    }
    if (typeof query !== 'string' || query.trim().length < 2) {
      throw new ReaderError(
        'invalid-query',
        localized(language, '检索词至少需要 2 个字符', 'Search query needs at least 2 characters'),
      )
    }
    const wanted = query.trim()
    const useNormalized = normalized === true
    if (useNormalized && normalizeSearchText(wanted).text.length < 2) {
      throw new ReaderError(
        'invalid-query',
        localized(language, '检索词在归一化后仍至少需要 2 个字符', 'Search query is still shorter than 2 characters after normalization'),
      )
    }
    if (scope !== undefined && scope !== 'book' && scope !== 'library') {
      throw new ReaderError(
        'invalid-search-scope',
        localized(language, '检索范围只支持 book 或 library', 'Search scope must be book or library'),
      )
    }
    const scoped = typeof bookId === 'string' && bookId.length > 0
    if ((scope === 'library' && scoped) || (scope === 'book' && !scoped)) {
      throw new ReaderError(
        'invalid-search-scope',
        localized(language, '检索范围与 book 参数不一致', 'Search scope does not match the book argument'),
      )
    }
    const hasChapter = chapter !== undefined && chapter !== null && String(chapter).trim() !== ''
    if (hasChapter && !scoped) {
      throw new ReaderError(
        'invalid-search-scope',
        localized(language, '限定章节检索需要同时提供 book', 'Chapter search requires a book'),
      )
    }

    const resolvedScope: SearchScope = scope === 'library' ? 'library' : scoped ? 'book' : 'library'
    const requestedTargets = searchTargets(targets, language)
    const pageOffset = searchOffset(offset, language)
    const useText = requestedTargets.includes('text')
    const useLocal = requestedTargets.some(target => target !== 'text')
    let textBooks: Book[] = []
    let textBooksTotal = 0
    let localBooks: Book[] = []
    let localBooksTotal = 0
    let chapterId: string | undefined
    if (scoped) {
      const book = await resolveBook(bookId)
      if (hasChapter) {
        const parsed = await ensureParsed(book)
        const target = findChapterByKey(parsed.chapters, chapter)
        if (!target) throw chapterNotFound(language, chapter, parsed.chapters)
        chapterId = target.id
      }
      textBooks = book.supported ? [book] : []
      textBooksTotal = textBooks.length
      localBooks = [book]
      localBooksTotal = 1
    } else {
      const all = await libraryBooks()
      const supported = all.filter(book => book.supported)
      textBooks = supported.slice(0, MAX_SEARCH_BOOKS)
      textBooksTotal = supported.length
      localBooks = all.slice(0, MAX_SEARCH_BOOKS)
      localBooksTotal = all.length
    }

    const allResults = limit === 0 || limit === 'all'
    const pageLimit = allResults ? MAX_SEARCH_RESULTS : Math.min(positiveInteger(limit, 20), 50)
    const fetchLimit = allResults ? MAX_SEARCH_RESULTS : Math.min(pageOffset + pageLimit, MAX_SEARCH_RESULTS)
    const context = boundedInteger(contextChars, DEFAULT_CONTEXT_CHARS, 0, MAX_CONTEXT_CHARS)
    const contextBefore = Math.floor(context / 3)

    let textResult: SearchProviderResult = {
      matches: [], limited: false, unreadable: false, unreadableBooks: [], scanned: 0,
    }
    let active = fallback
    let providerName = fallback.name
    let resultMode: SearchMode = 'literal'
    let fallbackInfo: SearchFallback | undefined
    if (useText) {
      try {
        active = await providerForRequest(mode)
        providerName = active.name
        resultMode = modeOfProvider(active)
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        if (mode === 'literal' || !errorRetryable(error)) throw providerInitFailure(error, language)
        // 选择失败时结果实际来自内置字面 provider，元数据同步改标。
        active = literalFallback
        providerName = literalFallback.name
        resultMode = 'literal'
        fallbackInfo = { from: mode, reason, cause: 'unavailable' }
      }
      const request: SearchProviderRequest = {
        query: wanted,
        books: textBooks,
        ...(chapterId ? { chapterId } : {}),
        maxResults: fetchLimit,
        contextBefore,
        contextAfter: context - contextBefore,
        normalized: useNormalized,
        applyBudget: !scoped,
      }
      try {
        textResult = validateSearchProviderResult(await active.search(request), request)
        if (textResult.fallback) fallbackInfo = { ...textResult.fallback, cause: textResult.fallback.cause ?? 'partial' }
        if (textResult.fallback && active.degradesToLiteral) { providerName = literalFallback.name; resultMode = 'literal' }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        const retryable = errorRetryable(error)
        // A transient failure of a literal-degrading provider falls back to the built-in literal provider.
        if (retryable && active.degradesToLiteral) {
          try {
            textResult = validateSearchProviderResult(await literalFallback.search(request), request)
            providerName = literalFallback.name; resultMode = 'literal'
            fallbackInfo = { from: active.name, reason, cause: 'unavailable' }
          } catch (fallbackError) {
            throw providerFailure(active.name, fallbackError, language)
          }
        } else {
          throw providerFailure(active.name, error, language)
        }
      }
    }

    const textHits: SearchHit[] = textResult.matches.map(match => ({ kind: 'text' as const, ...match }))
    let annotationHits: AnnotationSearchHit[] = []
    let noteHits: LongNoteSearchHit[] = []
    let metadataHits: MetadataSearchHit[] = []
    let localTruncated = false
    let localScanned = 0
    const localSkipped: LocalSkippedSource[] = []
    if (useLocal) {
      if (!local) {
        throw new ReaderError(
          'search-source-unavailable',
          localized(language, '当前环境未提供本地检索来源', 'Local search sources are not available'),
        )
      }
      const parsedCache = new Map<string, Promise<ParsedBookLookup>>()
      const parsedOf = (book: Book): Promise<ParsedBookLookup> => {
        const cached = parsedCache.get(book.id)
        if (cached) return cached
        const pending = ensureParsed(book).then(
          record => ({ record, failed: false }),
          () => ({ record: null, failed: true }),
        )
        parsedCache.set(book.id, pending)
        return pending
      }
      const localOptions = {
        query: wanted,
        normalized: useNormalized,
        ...(chapterId ? { chapterId } : {}),
        parsedOf,
        contextBefore,
        contextAfter: context - contextBefore,
        limit: fetchLimit,
      }
      const merge = (found: { truncated: boolean; scanned: number; skipped: LocalSkippedSource[] }) => {
        localTruncated = localTruncated || found.truncated
        localScanned = Math.max(localScanned, found.scanned)
        localSkipped.push(...found.skipped)
      }
      if (requestedTargets.includes('annotations')) {
        const found = await searchAnnotations(localBooks, local, localOptions)
        annotationHits = found.hits
        merge(found)
      }
      if (requestedTargets.includes('notes')) {
        const found = await searchLongNotes(localBooks, local, localOptions)
        noteHits = found.hits
        merge(found)
      }
      if (requestedTargets.includes('metadata')) {
        const found = await searchMetadata(localBooks, local, localOptions)
        metadataHits = found.hits
        merge(found)
      }
      if (localBooksTotal > localBooks.length) localTruncated = true
    }

    const combined: SearchHit[] = [...textHits, ...annotationHits, ...noteHits, ...metadataHits]
    const pageSize = allResults ? MAX_SEARCH_RESULTS : pageLimit
    const page = combined.slice(pageOffset, pageOffset + pageSize)
    const textTruncated = useText ? textResult.limited || fallbackInfo !== undefined || textResult.scanned < textBooksTotal : false
    return {
      matches: page,
      truncated: textTruncated || localTruncated || combined.length > pageOffset + pageSize,
      query: wanted,
      scope: resolvedScope,
      normalized: useNormalized,
      provider: providerName,
      mode: resultMode,
      ...(fallbackInfo ? { fallback: fallbackInfo } : {}),
      ...(chapterId ? { chapterId } : {}),
      targets: requestedTargets,
      offset: pageOffset,
      booksScanned: useText ? textResult.scanned : localScanned,
      booksTotal: useText ? textBooksTotal : localBooksTotal,
      ...(useLocal
        ? {
          localBooksScanned: localScanned,
          localBooksTotal,
          localTruncated,
          localSkipped,
        }
        : {}),
      unreadable: useText ? textResult.unreadable : false,
      unreadableBooks: useText ? textResult.unreadableBooks : [],
    }
  }
}
