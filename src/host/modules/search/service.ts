import type {
  AnnotationSearchHit,
  LongNoteSearchHit,
  MetadataSearchHit,
  SearchHit,
  SearchResult,
  SearchScope,
  SearchTarget,
} from '../../../shared/contracts/search.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { Book } from '../library/book.ts'
import type { BookCacheRecord } from '../reading/cache-store.ts'
import { chapterNotFound, findChapterByKey } from '../reading/chapter-key.ts'
import { ReaderError } from '../../lib/errors.ts'
import { errorRetryable } from '../../lib/errors.ts'
import { normalizeSearchText } from './normalize.ts'
import { createLiteralSearchProvider, validateSearchProviderResult } from './provider.ts'
import type { SearchProvider, SearchProviderRequest, SearchProviderResult } from './provider.ts'
import { searchAnnotations, searchLongNotes, searchMetadata } from './local-sources.ts'
import type { LocalSearchSources } from './local-sources.ts'

const MAX_SEARCH_BOOKS = 20
const MAX_SEARCH_RESULTS = 5000
const DEFAULT_CONTEXT_CHARS = 180
const MAX_CONTEXT_CHARS = 2000
const ALL_TARGETS: SearchTarget[] = ['text', 'annotations', 'notes', 'metadata']

export interface SearchDependencies {
  resolveBook(bookId: unknown): Promise<Book>
  libraryBooks(): Promise<Book[]>
  ensureParsed(book: Book): Promise<BookCacheRecord>
  workspaceLanguage?(): WorkspaceLanguage
  provider?: SearchProvider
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

function searchTargets(value: unknown, language: WorkspaceLanguage): SearchTarget[] {
  if (value === undefined) return ['text']
  if (!Array.isArray(value) || value.length === 0) {
    throw new ReaderError(
      'invalid-search-target',
      localized(language, 'targets 必须是非空数组', 'Search targets must be a non-empty array'),
    )
  }
  const wanted = new Set<SearchTarget>()
  for (const item of value) {
    if (!ALL_TARGETS.includes(item as SearchTarget)) {
      throw new ReaderError(
        'invalid-search-target',
        localized(
          language,
          `不支持的检索目标：${String(item)}；可用 text、annotations、notes、metadata`,
          `Unsupported search target: ${String(item)}; use text, annotations, notes or metadata`,
        ),
      )
    }
    wanted.add(item as SearchTarget)
  }
  return ALL_TARGETS.filter(target => wanted.has(target))
}

function searchOffset(value: unknown, language: WorkspaceLanguage): number {
  if (value === undefined || value === null || value === '') return 0
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(numeric) || numeric < 0) {
    throw new ReaderError(
      'invalid-search-offset',
      localized(language, 'offset 必须是非负整数', 'Search offset must be a non-negative integer'),
    )
  }
  return Math.min(numeric, MAX_SEARCH_RESULTS)
}

export function createSearch({
  resolveBook,
  libraryBooks,
  ensureParsed,
  workspaceLanguage = () => 'zh',
  provider,
  local,
}: SearchDependencies) {
  const active = provider ?? createLiteralSearchProvider(ensureParsed)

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
  }: any = {}): Promise<SearchResult> {
    const language = workspaceLanguage()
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
      matches: [],
      limited: false,
      unreadable: false,
      unreadableBooks: [],
      scanned: 0,
    }
    if (useText) {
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
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        const retryable = errorRetryable(error)
        throw new ReaderError(
          retryable ? 'search-provider-unavailable' : 'search-provider-invalid',
          localized(
            language,
            retryable
              ? `检索 Provider ${active.name} 暂时不可用：${reason}`
              : `检索 Provider ${active.name} 配置或请求无效：${reason}`,
            retryable
              ? `Search provider ${active.name} is temporarily unavailable: ${reason}`
              : `Search provider ${active.name} has an invalid configuration or request: ${reason}`,
          ),
          retryable,
        )
      }
    }

    const textHits: SearchHit[] = textResult.matches.map(match => ({ kind: 'text' as const, ...match }))
    let annotationHits: AnnotationSearchHit[] = []
    let noteHits: LongNoteSearchHit[] = []
    let metadataHits: MetadataSearchHit[] = []
    let localTruncated = false
    let localScanned = 0
    if (useLocal) {
      if (!local) {
        throw new ReaderError(
          'search-source-unavailable',
          localized(language, '当前环境未提供本地检索来源', 'Local search sources are not available'),
        )
      }
      const parsedCache = new Map<string, Promise<BookCacheRecord | null>>()
      const parsedOf = (book: Book): Promise<BookCacheRecord | null> => {
        const cached = parsedCache.get(book.id)
        if (cached) return cached
        const pending = ensureParsed(book).catch(() => null)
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
      if (requestedTargets.includes('annotations')) {
        const found = await searchAnnotations(localBooks, local, localOptions)
        annotationHits = found.hits
        localTruncated = localTruncated || found.truncated
      }
      if (requestedTargets.includes('notes')) {
        const found = await searchLongNotes(localBooks, local, localOptions)
        noteHits = found.hits
        localTruncated = localTruncated || found.truncated
      }
      if (requestedTargets.includes('metadata')) {
        const found = await searchMetadata(localBooks, local, localOptions)
        metadataHits = found.hits
        localTruncated = localTruncated || found.truncated
      }
      localScanned = localBooks.length
      if (localBooksTotal > localBooks.length) localTruncated = true
    }

    const combined: SearchHit[] = [...textHits, ...annotationHits, ...noteHits, ...metadataHits]
    const pageSize = allResults ? MAX_SEARCH_RESULTS : pageLimit
    const page = combined.slice(pageOffset, pageOffset + pageSize)
    const textTruncated = useText ? textResult.limited || textResult.scanned < textBooksTotal : false
    return {
      matches: page,
      truncated: textTruncated || localTruncated || combined.length > pageOffset + pageSize,
      query: wanted,
      scope: resolvedScope,
      normalized: useNormalized,
      provider: active.name,
      ...(chapterId ? { chapterId } : {}),
      targets: requestedTargets,
      offset: pageOffset,
      booksScanned: useText ? textResult.scanned : localScanned,
      booksTotal: useText ? textBooksTotal : localBooksTotal,
      ...(useLocal ? { localBooksScanned: localScanned, localBooksTotal } : {}),
      unreadable: useText ? textResult.unreadable : false,
      unreadableBooks: useText ? textResult.unreadableBooks : [],
    }
  }
}
