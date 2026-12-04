import type { SearchResult, SearchScope } from '../../../shared/contracts/search.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { Book } from '../library/book.ts'
import type { BookCacheRecord } from '../reading/cache-store.ts'
import { chapterNotFound, findChapterByKey } from '../reading/chapter-key.ts'
import { ReaderError } from '../../lib/errors.ts'
import { errorRetryable } from '../../lib/errors.ts'
import { normalizeSearchText } from './normalize.ts'
import { createLiteralSearchProvider, validateSearchProviderResult } from './provider.ts'
import type { SearchProvider, SearchProviderRequest, SearchProviderResult } from './provider.ts'

const MAX_SEARCH_BOOKS = 20
const MAX_SEARCH_RESULTS = 5000
const DEFAULT_CONTEXT_CHARS = 180
const MAX_CONTEXT_CHARS = 2000

export interface SearchDependencies {
  resolveBook(bookId: unknown): Promise<Book>
  libraryBooks(): Promise<Book[]>
  ensureParsed(book: Book): Promise<BookCacheRecord>
  workspaceLanguage?(): WorkspaceLanguage
  provider?: SearchProvider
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
    let books: Book[]
    let booksTotal: number
    let chapterId: string | undefined
    if (scoped) {
      const book = await resolveBook(bookId)
      if (hasChapter) {
        const parsed = await ensureParsed(book)
        const target = findChapterByKey(parsed.chapters, chapter)
        if (!target) throw chapterNotFound(language, chapter, parsed.chapters)
        chapterId = target.id
      }
      books = book.supported ? [book] : []
      booksTotal = books.length
    } else {
      const supported = (await libraryBooks()).filter(book => book.supported)
      books = supported.slice(0, MAX_SEARCH_BOOKS)
      booksTotal = supported.length
    }

    const allResults = limit === 0 || limit === 'all'
    const maxResults = allResults ? MAX_SEARCH_RESULTS : Math.min(positiveInteger(limit, 20), 50)
    const context = boundedInteger(contextChars, DEFAULT_CONTEXT_CHARS, 0, MAX_CONTEXT_CHARS)
    const contextBefore = Math.floor(context / 3)
    const request: SearchProviderRequest = {
      query: wanted,
      books,
      ...(chapterId ? { chapterId } : {}),
      maxResults,
      contextBefore,
      contextAfter: context - contextBefore,
      normalized: useNormalized,
      applyBudget: !scoped,
    }
    let result: SearchProviderResult
    try {
      result = validateSearchProviderResult(await active.search(request), request)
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
    return {
      matches: result.matches,
      truncated: result.limited || result.scanned < booksTotal,
      query: wanted,
      scope: resolvedScope,
      normalized: useNormalized,
      provider: active.name,
      ...(chapterId ? { chapterId } : {}),
      booksScanned: result.scanned,
      booksTotal,
      unreadable: result.unreadable,
      unreadableBooks: result.unreadableBooks,
    }
  }
}
