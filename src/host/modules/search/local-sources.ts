import type { LibraryMeta } from '../../../shared/contracts/library.ts'
import type {
  AnnotationSearchHit,
  LongNoteSearchHit,
  MetadataSearchField,
  MetadataSearchHit,
} from '../../../shared/contracts/search.ts'
import type {
  NoteBookRef,
  NoteFileContent,
  NoteFileRecord,
  NoteRecord,
} from '../../../shared/contracts/notes.ts'
import type { Book } from '../library/book.ts'
import type { BookCacheRecord } from '../reading/cache-store.ts'
import { buildNoteSource } from '../notes/source.ts'
import { normalizeSearchText } from './normalize.ts'

export interface NoteFileSource {
  list(book: NoteBookRef): Promise<NoteFileRecord[]>
  read(book: NoteBookRef, id: string): Promise<NoteFileContent>
}

export interface LocalSearchSources {
  annotations(bookId: string): Promise<NoteRecord[]>
  noteFiles(): Promise<NoteFileSource>
  libraryMeta(): Promise<LibraryMeta>
}

export interface LocalSearchOptions {
  query: string
  normalized: boolean
  chapterId?: string
  parsedOf(book: Book): Promise<BookCacheRecord | null>
  contextBefore: number
  contextAfter: number
  limit: number
}

export interface LocalSearchHits<T> {
  hits: T[]
  truncated: boolean
}

interface TextMatch {
  start: number
  end: number
}

function matchText(text: string, options: Pick<LocalSearchOptions, 'query' | 'normalized'>): TextMatch | null {
  if (!text) return null
  if (options.normalized) {
    const haystack = normalizeSearchText(text)
    const needle = normalizeSearchText(options.query).text
    if (!needle) return null
    const index = haystack.text.indexOf(needle)
    if (index < 0) return null
    return { start: haystack.starts[index], end: haystack.ends[index + needle.length - 1] }
  }
  const index = text.toLowerCase().indexOf(options.query.toLowerCase())
  return index < 0 ? null : { start: index, end: index + options.query.length }
}

function snippetOf(text: string, match: TextMatch, options: LocalSearchOptions): string {
  const start = Math.max(0, match.start - options.contextBefore)
  const end = Math.min(text.length, match.end + options.contextAfter)
  return text.slice(start, end).replace(/\s+/g, ' ').trim()
}

function firstMatch(fields: readonly string[], options: LocalSearchOptions): { text: string; match: TextMatch } | null {
  for (const text of fields) {
    const match = matchText(text, options)
    if (match) return { text, match }
  }
  return null
}

export async function searchAnnotations(
  books: readonly Book[],
  sources: LocalSearchSources,
  options: LocalSearchOptions,
): Promise<LocalSearchHits<AnnotationSearchHit>> {
  const hits: AnnotationSearchHit[] = []
  for (const book of books) {
    let records: NoteRecord[]
    try {
      records = await sources.annotations(book.id)
    } catch {
      // One unreadable notes file must not hide annotations from other books.
      continue
    }
    for (const record of records) {
      if (options.chapterId && record.chapterId !== options.chapterId) continue
      const matched = firstMatch([record.quote, record.note, record.annotation], options)
      if (!matched) continue
      if (hits.length >= options.limit) return { hits, truncated: true }
      const parsed = await options.parsedOf(book)
      const chapter = parsed?.chapters.find(item => item.id === record.chapterId)
      const source = buildNoteSource(book, chapter, record)
      hits.push({
        kind: 'annotation',
        noteId: record.id,
        noteKind: record.kind,
        bookId: book.id,
        bookTitle: book.title,
        chapterId: record.chapterId,
        ...(chapter ? { chapterTitle: chapter.title } : {}),
        quote: record.quote,
        note: record.note,
        snippet: snippetOf(matched.text, matched.match, options),
        ...(source.locator ? { locator: source.locator } : {}),
        ...(source.jumpUrl ? { jumpUrl: source.jumpUrl } : {}),
        source,
      })
    }
  }
  return { hits, truncated: false }
}

export async function searchLongNotes(
  books: readonly Book[],
  sources: LocalSearchSources,
  options: LocalSearchOptions,
): Promise<LocalSearchHits<LongNoteSearchHit>> {
  if (options.chapterId) return { hits: [], truncated: false }
  const files = await sources.noteFiles()
  const hits: LongNoteSearchHit[] = []
  for (const book of books) {
    let records: NoteFileRecord[]
    try {
      records = await files.list(book)
    } catch {
      // One unreadable notes directory must not hide notes from other books.
      continue
    }
    for (const record of records) {
      const titleMatch = matchText(record.title, options)
      let body = ''
      let bodyMatch: TextMatch | null = null
      if (!titleMatch) {
        try {
          body = (await files.read(book, record.id)).body
          bodyMatch = matchText(body, options)
        } catch {
          // Skip an unreadable long note instead of failing the whole search.
          continue
        }
      }
      if (!bodyMatch && !titleMatch) continue
      if (hits.length >= options.limit) return { hits, truncated: true }
      hits.push({
        kind: 'note',
        noteId: record.id,
        noteKind: record.kind,
        bookId: book.id,
        bookTitle: book.title,
        title: record.title,
        path: record.path,
        snippet: titleMatch ? record.title : bodyMatch ? snippetOf(body, bodyMatch, options) : '',
      })
    }
  }
  return { hits, truncated: false }
}

export async function searchMetadata(
  books: readonly Book[],
  sources: LocalSearchSources,
  options: LocalSearchOptions,
): Promise<LocalSearchHits<MetadataSearchHit>> {
  if (options.chapterId) return { hits: [], truncated: false }
  const meta = await sources.libraryMeta()
  const hits: MetadataSearchHit[] = []
  for (const book of books) {
    const fields: Array<{ field: MetadataSearchField; value: string }> = [
      { field: 'title', value: book.title },
    ]
    for (const tag of meta.tags[book.id] ?? []) fields.push({ field: 'tag', value: tag })
    const author = (await options.parsedOf(book))?.author?.trim()
    if (author) fields.push({ field: 'author', value: author })
    for (const field of fields) {
      if (!matchText(field.value, options)) continue
      if (hits.length >= options.limit) return { hits, truncated: true }
      hits.push({
        kind: 'metadata',
        bookId: book.id,
        bookTitle: book.title,
        field: field.field,
        value: field.value,
        snippet: field.value,
      })
    }
  }
  return { hits, truncated: false }
}
