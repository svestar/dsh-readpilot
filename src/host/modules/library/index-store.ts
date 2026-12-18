import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BookFormat } from '../../../shared/book-format.ts'
import { writeJson } from '../../lib/fs-json.ts'
import type { Book } from './book.ts'

export const LIBRARY_INDEX_VERSION = 1

export interface LibraryRecord {
  bookId: string
  contentKey: string
  path: string
  title: string
  format: BookFormat
  size: number
  mtimeMs: number
  duplicateOf?: string
}

export interface LibraryIndex {
  version: number
  records: Record<string, LibraryRecord>
}

export function emptyLibraryIndex(): LibraryIndex {
  return { version: LIBRARY_INDEX_VERSION, records: {} }
}

function indexPath(dataDir: string): string {
  return join(dataDir, 'library-index.json')
}

export interface LibraryIndexReadOptions {
  /** 测试注入点；生产调用使用 fs.readFile。 */
  readText?(path: string): Promise<string>
}

export async function loadLibraryIndex(dataDir: string, options: LibraryIndexReadOptions = {}): Promise<LibraryIndex> {
  const readText = options.readText ?? (path => readFile(path, 'utf8'))
  let text: string
  try {
    text = await readText(indexPath(dataDir))
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return emptyLibraryIndex()
    throw error
  }
  let value: Partial<LibraryIndex>
  try {
    value = JSON.parse(text) as Partial<LibraryIndex>
  } catch {
    return emptyLibraryIndex()
  }
  if (!value || typeof value !== 'object' || value.version !== LIBRARY_INDEX_VERSION) {
    return emptyLibraryIndex()
  }
  if (!value.records || typeof value.records !== 'object') return emptyLibraryIndex()
  return {
    version: LIBRARY_INDEX_VERSION,
    records: value.records,
  }
}

export async function saveLibraryIndex(dataDir: string, index: LibraryIndex): Promise<void> {
  await writeJson(indexPath(dataDir), index)
}

/** Remove one book record; the caller decides whether another path is promoted first. */
export function deleteLibraryRecord(index: LibraryIndex, bookId: string): void {
  delete index.records[bookId]
}

/**
 * Reuse an existing bookId when content moves; never auto-merge copies.
 * A duplicate is exposed with duplicateOf and resolved by the user.
 * `legacyKeys` maps scanned paths to their pre-full-hash EPUB keys so an old
 * index record still matches after a rename and keeps its bookId.
 */
export function reconcileBooks(
  books: readonly Book[],
  index: LibraryIndex,
  legacyKeys?: ReadonlyMap<string, string>,
): Book[] {
  const currentPaths = new Set(books.map(book => book.path))
  const seenContent = new Map<string, string>()
  const result: Book[] = []

  for (const book of books) {
    const pathRecord = Object.values(index.records).find(record => record.path === book.path)
    let id = book.id
    let duplicateOf: string | undefined

    if (pathRecord) {
      id = pathRecord.bookId
      if (pathRecord.contentKey === book.contentKey) {
        duplicateOf = pathRecord.duplicateOf
      } else {
        pathRecord.contentKey = book.contentKey
        pathRecord.duplicateOf = undefined
      }
    } else {
      const legacyKey = legacyKeys?.get(book.path)
      const candidates = Object.values(index.records).filter(record =>
        record.contentKey === book.contentKey
        || (legacyKey !== undefined && record.contentKey === legacyKey))
      const renamed = candidates.find(record => !currentPaths.has(record.path))
      if (renamed) {
        id = renamed.bookId
        renamed.path = book.path
        duplicateOf = renamed.duplicateOf
      } else {
        const canonical = seenContent.get(book.contentKey)
          ?? candidates.find(record => !record.duplicateOf)?.bookId
        if (canonical) duplicateOf = canonical
      }
    }

    const seen = seenContent.get(book.contentKey)
    if (!duplicateOf && seen && seen !== id) duplicateOf = seen
    if (!duplicateOf) seenContent.set(book.contentKey, id)

    const next: Book = {
      ...book,
      id,
      contentKey: book.contentKey,
      ...(duplicateOf ? { duplicateOf } : {}),
    }
    result.push(next)
    index.records[id] = {
      bookId: id,
      contentKey: book.contentKey,
      path: book.path,
      title: book.title,
      format: book.format,
      size: book.size,
      mtimeMs: book.mtimeMs,
      ...(duplicateOf ? { duplicateOf } : {}),
    }
  }

  return result.sort((left, right) => right.mtimeMs - left.mtimeMs || left.path.localeCompare(right.path))
}
