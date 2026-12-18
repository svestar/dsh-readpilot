import { createHash } from 'node:crypto'
import { access, open, readdir, stat, type FileHandle } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { formatOf, isSupportedFormat, type BookFormat } from '../../../shared/book-format.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { BookSummary } from '../../../shared/contracts/reading.ts'
import { ReaderError } from '../../lib/errors.ts'
import { NOTES_DIR_NAME, NOTES_MARKER } from '../../lib/notes-paths.ts'

export const MAX_LIBRARY_FILES = 2000
/** 超过该大小的文件不再计算旧首尾采样键，避免为旧索引迁移额外读取超大文件。 */
export const MAX_LEGACY_KEY_BYTES = 64 * 1024 * 1024
const SCAN_STAT_CONCURRENCY = 16
const CONTENT_SAMPLE_BYTES = 64 * 1024

interface BookCandidate {
  path: string
  title: string
  format: import('../../../shared/book-format.ts').BookFormat
}

async function mapLimit<T, R>(items: readonly T[], limit: number, mapper: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await mapper(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

export type Book = BookSummary

export interface LegacyIndexRecord {
  path: string
  contentKey: string
  format: BookFormat
  size?: number
}

export interface ScanOptions {
  maxDepth?: number
  maxFiles?: number
  /** 现有索引记录；仅当候选没有同路径或精确指纹记录时，才按需计算旧采样键。 */
  legacyIndex?: readonly LegacyIndexRecord[]
}

export function bookIdFor(realPath: string): string {
  const identity = process.platform === 'win32' ? realPath.toLowerCase() : realPath
  return createHash('sha1').update(identity).digest('hex').slice(0, 16)
}

async function sampledContentKey(handle: FileHandle, size: number): Promise<string> {
  const hash = createHash('sha256')
  hash.update(`size:${size}\n`)
  const headSize = Math.min(size, CONTENT_SAMPLE_BYTES)
  const tailSize = Math.min(Math.max(size - headSize, 0), CONTENT_SAMPLE_BYTES)
  const head = Buffer.alloc(headSize)
  const tail = Buffer.alloc(tailSize)
  if (headSize > 0) await handle.read(head, 0, headSize, 0)
  if (tailSize > 0) await handle.read(tail, 0, tailSize, size - tailSize)
  hash.update(head)
  if (tailSize > 0) hash.update(tail)
  return hash.digest('hex')
}

async function fullContentKey(handle: FileHandle, size: number): Promise<string> {
  const hash = createHash('sha256')
  hash.update(`size:${size}\n`)
  const buffer = Buffer.alloc(CONTENT_SAMPLE_BYTES)
  let position = 0
  while (position < size) {
    const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, size - position), position)
    if (bytesRead <= 0) break
    hash.update(buffer.subarray(0, bytesRead))
    position += bytesRead
  }
  return hash.digest('hex')
}

/** EPUB 与 TXT/MD 按全文哈希；PDF 等仅采样首尾以控制大文件读取成本。 */
export function usesFullContentHash(format: BookFormat | undefined): boolean {
  return format === 'epub' || format === 'txt' || format === 'md'
}

export async function contentKeyFor(filePath: string, size: number, format?: BookFormat): Promise<string> {
  const handle = await open(filePath, 'r')
  try {
    return usesFullContentHash(format) ? await fullContentKey(handle, size) : await sampledContentKey(handle, size)
  } finally {
    await handle.close()
  }
}

/** 升级前所有格式都用的首尾采样指纹；只用于匹配旧索引与旧备份，不写入新的书库身份。 */
export async function legacyContentKeyFor(filePath: string, size: number): Promise<string> {
  const handle = await open(filePath, 'r')
  try {
    return await sampledContentKey(handle, size)
  } finally {
    await handle.close()
  }
}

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

export interface LibraryScanSnapshot {
  books: Book[]
  /** 旧首尾采样指纹，按路径索引；仅对需要旧索引改名迁移的候选按需计算。 */
  legacyKeys: Map<string, string>
  /** 因超过 `MAX_LEGACY_KEY_BYTES` 而未计算旧键的文件路径。 */
  legacyKeysSkipped: string[]
}

export async function scanLibraryWithLegacyKeys(root: string, options: ScanOptions = {}): Promise<LibraryScanSnapshot> {
  const maxDepth = options.maxDepth ?? 3
  const maxFiles = options.maxFiles ?? MAX_LIBRARY_FILES
  const candidates: BookCandidate[] = []

  async function walk(directory: string, depth: number): Promise<void> {
    if (candidates.length >= maxFiles) return
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (candidates.length >= maxFiles) return
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'AGENTS.md') continue
      const full = join(directory, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === NOTES_DIR_NAME) {
          try {
            await access(join(full, NOTES_MARKER))
            continue
          } catch {
            // A plain directory named notes is still a possible book folder.
          }
        }
        if (depth < maxDepth) await walk(full, depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      const format = formatOf(entry.name)
      if (!format) continue
      candidates.push({
        path: full,
        title: basename(entry.name, extname(entry.name)),
        format,
      })
    }
  }

  await walk(root, 0)
  const scanned = await mapLimit(candidates, SCAN_STAT_CONCURRENCY, async candidate => {
    let info
    try {
      info = await stat(candidate.path)
    } catch {
      return null
    }
    if (!info.isFile() || info.size === 0) return null
    let contentKey: string
    try {
      contentKey = await contentKeyFor(candidate.path, info.size, candidate.format)
    } catch {
      return null
    }
    return {
      id: bookIdFor(candidate.path),
      title: candidate.title,
      path: candidate.path,
      format: candidate.format,
      supported: isSupportedFormat(candidate.format),
      size: info.size,
      mtimeMs: info.mtimeMs,
      contentKey,
    } satisfies Book
  })
  const validBooks = scanned.filter((book): book is Book => book !== null)
  const legacyKeys = new Map<string, string>()
  const legacyKeysSkipped: string[] = []
  const legacyIndex = options.legacyIndex ?? []
  if (legacyIndex.length > 0) {
    const currentPaths = new Set(validBooks.map(book => book.path))
    const indexedPaths = new Set(legacyIndex.map(record => record.path))
    const fullKeys = new Set(validBooks.map(book => book.contentKey))
    const oldRecords = legacyIndex.filter(record => !currentPaths.has(record.path) && usesFullContentHash(record.format))
    const legacyOldRecords = oldRecords.filter(record => !fullKeys.has(record.contentKey))
    const exactOldKeys = new Set(oldRecords.map(record => record.contentKey))
    const sizedLegacyRecords = legacyOldRecords.every(record => typeof record.size === 'number')
    const legacySizes = new Set(sizedLegacyRecords
      ? legacyOldRecords.map(record => `${record.format}:${record.size}`)
      : [])
    if (legacyOldRecords.length > 0) {
      const needed = validBooks.filter(book =>
        usesFullContentHash(book.format)
        && !indexedPaths.has(book.path)
        && !exactOldKeys.has(book.contentKey)
        && (!sizedLegacyRecords || legacySizes.has(`${book.format}:${book.size}`)))
      await mapLimit(needed, SCAN_STAT_CONCURRENCY, async book => {
        if (book.size > MAX_LEGACY_KEY_BYTES) {
          legacyKeysSkipped.push(book.path)
          return
        }
        try {
          legacyKeys.set(book.path, await legacyContentKeyFor(book.path, book.size))
        } catch {
          // 旧键只用于兼容迁移，读取失败不影响当前指纹。
        }
      })
    }
  }
  return {
    books: validBooks.sort((left, right) => right.mtimeMs - left.mtimeMs || left.path.localeCompare(right.path)),
    legacyKeys,
    legacyKeysSkipped: legacyKeysSkipped.sort(),
  }
}

export async function scanLibrary(root: string, options: ScanOptions = {}): Promise<Book[]> {
  return (await scanLibraryWithLegacyKeys(root, options)).books
}
