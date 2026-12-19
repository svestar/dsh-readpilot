import { readFile, stat } from 'node:fs/promises'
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

const RECORD_STAT_CONCURRENCY = 16

/** 只有路径确定不存在（ENOENT/ENOTDIR）才算消失；权限、忙等其它错误视为未知。 */
function isMissingPathError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/**
 * 对索引中本轮未扫描到的旧记录做存在性检查，返回确认路径已不存在的记录 bookId。
 * 仍存在但未扫到的文件（深度、文件数上限）和不可访问的文件（权限等错误）不判定为消失。
 */
export async function findMissingRecordIds(index: LibraryIndex, scannedPaths: ReadonlySet<string>): Promise<Set<string>> {
  const missing = new Set<string>()
  const candidates = Object.values(index.records).filter(record => !scannedPaths.has(record.path))
  let next = 0
  const workers = Array.from({ length: Math.min(RECORD_STAT_CONCURRENCY, candidates.length) }, async () => {
    while (next < candidates.length) {
      const record = candidates[next++]
      try {
        await stat(record.path)
      } catch (error) {
        if (isMissingPathError(error)) missing.add(record.bookId)
      }
    }
  })
  await Promise.all(workers)
  return missing
}

interface ResolvedBook {
  book: Book
  id: string
  inherited?: string
  hadRecord: boolean
  wasCanonical: boolean
}

export interface ReconcileOptions {
  /** 扫描层确认已消失（路径不存在）的旧记录 bookId；用于区分暂时未扫描与文件已删除。 */
  missingBookIds?: ReadonlySet<string>
}

/**
 * Reuse an existing bookId when content moves; never auto-merge copies.
 * A duplicate is exposed with duplicateOf and resolved by the user.
 * Only exact content keys decide content equality and duplicate relations.
 * `legacyKeys` maps scanned paths to their pre-full-hash keys and is only used
 * for rename/move migration of old index records.
 * `options.missingBookIds` lists unscanned records whose files are confirmed gone.
 */
export function reconcileBooks(
  books: readonly Book[],
  index: LibraryIndex,
  legacyKeys?: ReadonlyMap<string, string>,
  options: ReconcileOptions = {},
): Book[] {
  const currentPaths = new Set(books.map(book => book.path))
  const original = Object.values(index.records)
  const originalById = new Map(original.map(record => [record.bookId, record]))
  const byPath = new Map<string, LibraryRecord>()
  for (const record of original) {
    if (!byPath.has(record.path)) byPath.set(record.path, record)
  }
  const claimed = new Set<string>()
  const findRename = (contentKey: string): LibraryRecord | undefined => {
    const candidates = original.filter(record =>
      record.contentKey === contentKey
      && !currentPaths.has(record.path)
      && !claimed.has(record.bookId))
    return candidates.find(record => !record.duplicateOf) ?? candidates[0]
  }

  // 第一遍：路径、精确键、旧采样键只负责解析 id 并保留原 duplicateOf，全部迁移完成后再判内容相等。
  const resolved: ResolvedBook[] = books.map(book => {
    const pathRecord = byPath.get(book.path)
    if (pathRecord) {
      claimed.add(pathRecord.bookId)
      return {
        book,
        id: pathRecord.bookId,
        inherited: pathRecord.duplicateOf,
        hadRecord: true,
        wasCanonical: !pathRecord.duplicateOf,
      }
    }
    const legacyKey = legacyKeys?.get(book.path)
    const renamed = findRename(book.contentKey)
      ?? (legacyKey === undefined ? undefined : findRename(legacyKey))
    if (renamed) {
      claimed.add(renamed.bookId)
      return {
        book,
        id: renamed.bookId,
        inherited: renamed.duplicateOf,
        hadRecord: true,
        wasCanonical: !renamed.duplicateOf,
      }
    }
    return { book, id: book.id, hadRecord: false, wasCanonical: false }
  })

  for (const item of resolved) {
    const keepsDuplicate = item.inherited !== undefined
      && item.inherited !== item.id
      && originalById.has(item.inherited)
    index.records[item.id] = {
      bookId: item.id,
      contentKey: item.book.contentKey,
      path: item.book.path,
      title: item.book.title,
      format: item.book.format,
      size: item.book.size,
      mtimeMs: item.book.mtimeMs,
      ...(keepsDuplicate ? { duplicateOf: item.inherited } : {}),
    }
  }

  // 第二遍：按当前精确 contentKey 分组重建主副本关系，旧关系仅在目标仍同内容时延续。
  const resolvedById = new Map(resolved.map(item => [item.id, item]))
  const vanished = new Set([...(options.missingBookIds ?? [])].filter(id => !resolvedById.has(id)))
  const waitsForUnscanned = (item: ResolvedBook): boolean => {
    if (item.inherited === undefined) return false
    const target = originalById.get(item.inherited)
    return Boolean(target && target.bookId !== item.id && !resolvedById.has(item.inherited) && !vanished.has(item.inherited))
  }
  const groups = new Map<string, ResolvedBook[]>()
  for (const item of resolved) {
    const group = groups.get(item.book.contentKey)
    if (group) group.push(item)
    else groups.set(item.book.contentKey, [item])
  }
  for (const group of groups.values()) {
    const inherits = (item: ResolvedBook): boolean => {
      const target = item.inherited ? resolvedById.get(item.inherited) : undefined
      return Boolean(target && target.id !== item.id && target.book.contentKey === item.book.contentKey)
    }
    const eligible = group.filter(item => !inherits(item) && !waitsForUnscanned(item))
    const canonical = eligible.find(item => item.wasCanonical)
      ?? eligible.find(item => item.hadRecord)
      ?? eligible[0]
      ?? group.find(item => !waitsForUnscanned(item))
      ?? group[0]
    for (const item of group) {
      if (item.id === canonical.id || waitsForUnscanned(item)) continue
      const record = index.records[item.id]
      const target = index.records[canonical.id]
      if (target && target.contentKey === record.contentKey) {
        record.duplicateOf = canonical.id
      }
    }
  }

  // 所有记录（含本轮未扫描到的旧记录）都必须指向仍存在且内容精确相同的目标。
  // 未扫描任一侧时 key 可能分属旧采样与全量两代，保留关系等待下一轮；仅双方本轮确认且内容不同时清空。
  // 已确认消失的目标（文件删除）释放关系并清理该旧记录，副本恢复为独立书目。
  const scannedIds = new Set(resolvedById.keys())
  const vanishedTargets = new Set<string>()
  for (const record of Object.values(index.records)) {
    if (!record.duplicateOf) continue
    const target = index.records[record.duplicateOf]
    if (!target || target.bookId === record.bookId) {
      delete record.duplicateOf
      continue
    }
    if (vanished.has(target.bookId)) {
      delete record.duplicateOf
      vanishedTargets.add(target.bookId)
      continue
    }
    if (target.contentKey === record.contentKey) continue
    if (scannedIds.has(record.bookId) && scannedIds.has(target.bookId)) {
      delete record.duplicateOf
    }
  }
  for (const bookId of vanishedTargets) deleteLibraryRecord(index, bookId)

  const result: Book[] = resolved.map(item => {
    const duplicateOf = index.records[item.id].duplicateOf
    return {
      ...item.book,
      id: item.id,
      contentKey: item.book.contentKey,
      ...(duplicateOf ? { duplicateOf } : {}),
    }
  })
  return result.sort((left, right) => right.mtimeMs - left.mtimeMs || left.path.localeCompare(right.path))
}
