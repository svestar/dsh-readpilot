import { createHash } from 'node:crypto'
import { open, readdir, stat, type FileHandle } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { formatOf, isSupportedFormat, type BookFormat } from '../../../shared/book-format.ts'
import type { BookSummary } from '../../../shared/contracts/reading.ts'
import { NOTES_DIR_NAME } from '../../lib/notes-paths.ts'
import { isOwnedNotesDir, notesDirState } from './notes-dir.ts'

export {
  findBookMatches,
  findBookByKey,
  resolveBookWithLanguage,
  bookLookupError,
} from './book-lookup.ts'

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

function errorCode(error: unknown): string {
  return (error as NodeJS.ErrnoException | null)?.code ?? 'UNKNOWN'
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
  /** 测试注入点：走查枚举结束、逐个 stat/哈希前调用，用于模拟扫描期改名竞态。 */
  afterWalk?(): Promise<void> | void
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

export interface ScanCoverage {
  root: string
  rootAccessible: boolean
  truncated: boolean
  /** 本轮完整枚举（无截断、无 readdir 错误）的目录。 */
  visitedDirs: ReadonlySet<string>
  /** 被扫描规则确定性跳过的目录（隐藏、node_modules、带标记的笔记目录）。 */
  excludedDirs: ReadonlySet<string>
  /** 完整访问中确认不符合扫描条件的已知路径（空文件、目录、非文件）。 */
  excludedPaths: ReadonlySet<string>
  /** 已枚举但 stat/读取失败的路径及其错误码；ENOENT 表示走查后消失的竞态。 */
  unreadablePaths: ReadonlyMap<string, string>
}

export interface LibraryScanSnapshot extends ScanCoverage {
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
  const visitedDirs = new Set<string>()
  const excludedDirs = new Set<string>()
  const excludedPaths = new Set<string>()
  const unreadablePaths = new Map<string, string>()
  let rootAccessible = true
  let truncated = false

  async function walk(directory: string, depth: number, userNotes = false): Promise<void> {
    if (candidates.length >= maxFiles) {
      truncated = true
      return
    }
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch {
      if (depth === 0) rootAccessible = false
      return
    }
    for (const entry of entries) {
      if (candidates.length >= maxFiles) {
        truncated = true
        return
      }
      const full = join(directory, entry.name)
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'AGENTS.md') {
        if (entry.isDirectory()) excludedDirs.add(full)
        continue
      }
      if (entry.isDirectory()) {
        if (formatOf(entry.name)) excludedPaths.add(full)
        if (entry.name === NOTES_DIR_NAME) {
          const state = await notesDirState(full)
          // 只有插件自有的笔记目录整目录排除；误写标记的用户目录按普通目录扫描顶层书籍文件。
          if (state === 'plugin') {
            excludedDirs.add(full)
            continue
          }
          if (depth < maxDepth) await walk(full, depth + 1, state === 'user')
          continue
        }
        // 用户 notes 目录里插件为每本书建的子目录（带 `.book.json`）仍跳过，避免把笔记当书。
        if (userNotes && await isOwnedNotesDir(full)) {
          excludedDirs.add(full)
          continue
        }
        if (depth < maxDepth) await walk(full, depth + 1, false)
        continue
      }
      if (!entry.isFile()) {
        if (formatOf(entry.name)) excludedPaths.add(full)
        continue
      }
      const format = formatOf(entry.name)
      if (!format) continue
      candidates.push({
        path: full,
        title: basename(entry.name, extname(entry.name)),
        format,
      })
    }
    visitedDirs.add(directory)
  }

  await walk(root, 0)
  if (rootAccessible) await options.afterWalk?.()
  const scanned = await mapLimit(candidates, SCAN_STAT_CONCURRENCY, async candidate => {
    let info
    try {
      info = await stat(candidate.path)
    } catch (error) {
      unreadablePaths.set(candidate.path, errorCode(error))
      return null
    }
    if (!info.isFile() || info.size === 0) {
      excludedPaths.add(candidate.path)
      return null
    }
    let contentKey: string
    try {
      contentKey = await contentKeyFor(candidate.path, info.size, candidate.format)
    } catch (error) {
      unreadablePaths.set(candidate.path, errorCode(error))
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
    const legacySizes = legacyOldRecords.every(record => typeof record.size === 'number')
      ? new Set(legacyOldRecords.map(record => record.size))
      : null
    if (legacyOldRecords.length > 0) {
      const needed = validBooks.filter(book =>
        usesFullContentHash(book.format)
        && !indexedPaths.has(book.path)
        && !exactOldKeys.has(book.contentKey)
        && (legacySizes === null || legacySizes.has(book.size)))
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
    root,
    rootAccessible,
    truncated,
    visitedDirs,
    excludedDirs,
    excludedPaths,
    unreadablePaths,
    books: validBooks.sort((left, right) => right.mtimeMs - left.mtimeMs || left.path.localeCompare(right.path)),
    legacyKeys,
    legacyKeysSkipped: legacyKeysSkipped.sort(),
  }
}

export async function scanLibrary(root: string, options: ScanOptions = {}): Promise<Book[]> {
  return (await scanLibraryWithLegacyKeys(root, options)).books
}
