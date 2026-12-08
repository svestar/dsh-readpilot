import type { SearchMatch } from '../../../shared/contracts/search.ts'
import type { SearchProvider, SearchProviderRequest, SearchProviderResult } from './provider.ts'

/** A sparse literal result set is the signal that semantic candidates may help. */
const MIN_LITERAL_HITS = 3

function keyOf(match: SearchMatch): string {
  return match.locator || `${match.bookId}:${match.chapterId}:${match.offset}`
}

/**
 * Literal-first hybrid: keep literal matches, and only ask the semantic
 * provider when literal search found fewer than {@link MIN_LITERAL_HITS}.
 * Semantic-only hits fill the remaining slots; duplicates are dropped.
 */
export function createHybridSearchProvider(literal: SearchProvider, semantic: SearchProvider): SearchProvider {
  return {
    name: 'hybrid',
    async search(request: SearchProviderRequest): Promise<SearchProviderResult> {
      const literalResult = await literal.search(request)
      if (literalResult.matches.length >= Math.min(MIN_LITERAL_HITS, request.maxResults)) {
        return literalResult
      }
      const semanticResult = await semantic.search({
        ...request,
        maxResults: request.maxResults * 2,
      })
      const seen = new Set(literalResult.matches.map(keyOf))
      const matches: SearchMatch[] = [...literalResult.matches]
      for (const match of semanticResult.matches) {
        const key = keyOf(match)
        if (seen.has(key)) continue
        seen.add(key)
        matches.push(match)
        if (matches.length >= request.maxResults) break
      }
      const unreadableBooks = [...literalResult.unreadableBooks]
      for (const book of semanticResult.unreadableBooks) {
        if (!unreadableBooks.some(item => item.bookId === book.bookId)) unreadableBooks.push(book)
      }
      return {
        matches: matches.slice(0, request.maxResults),
        limited: literalResult.limited || semanticResult.limited || matches.length > request.maxResults,
        unreadable: literalResult.unreadable || semanticResult.unreadable,
        unreadableBooks,
        scanned: Math.max(literalResult.scanned, semanticResult.scanned),
      }
    },
  }
}