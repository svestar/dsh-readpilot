import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { ReaderError } from '../../lib/errors.ts'
import type { Book } from './book.ts'

/** All books matching a key; exact id/title wins over substring matches. */
export function findBookMatches(books: readonly Book[], key: unknown): Book[] {
  if (typeof key !== 'string' || !key.trim()) return []
  const wanted = key.trim()
  const lowered = wanted.toLowerCase()
  const byId = books.filter(book => book.id === wanted)
  if (byId.length > 0) return byId
  const exact = books.filter(book => book.title === wanted)
  if (exact.length > 0) return exact
  const caseInsensitive = books.filter(book => book.title.toLowerCase() === lowered)
  if (caseInsensitive.length > 0) return caseInsensitive
  return books.filter(book => book.title.toLowerCase().includes(lowered))
}

/** Resolve a key only when it identifies one book; ambiguity stays ambiguous. */
export function findBookByKey(books: readonly Book[], key: unknown): Book | undefined {
  const matches = findBookMatches(books, key)
  return matches.length === 1 ? matches[0] : undefined
}

/** Resolve a key or throw with the workspace language, fetching it only on failure. */
export async function resolveBookWithLanguage(
  books: readonly Book[],
  key: unknown,
  language: () => Promise<WorkspaceLanguage>,
): Promise<Book> {
  const found = findBookByKey(books, key)
  if (found) return found
  throw bookLookupError(await language(), key, books)
}

/** Stable error for a missing or ambiguous book key, with candidates when ambiguous. */
export function bookLookupError(language: WorkspaceLanguage, key: unknown, books: readonly Book[]): ReaderError {
  const matches = findBookMatches(books, key)
  if (matches.length > 1) {
    const sample = matches.slice(0, 8).map(book => `${book.id} ${book.title}`).join('; ')
    return new ReaderError(
      'book-ambiguous',
      language === 'en'
        ? `Book title is ambiguous: ${String(key)}. Candidates: ${sample}`
        : `书名有歧义：${String(key)}。候选：${sample}`,
    )
  }
  return new ReaderError(
    'book-not-found',
    language === 'en' ? `Book not found in the library: ${String(key)}` : `书库中找不到书籍：${String(key)}`,
  )
}
