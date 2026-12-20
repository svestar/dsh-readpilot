import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BookFormat } from '../../../shared/book-format.ts'
import { writeJson } from '../../lib/fs-json.ts'
import { bookIdFor, type Book } from './book.ts'
import { isWithin } from './probe.ts'
import { assignPromotedSuccessors, findRevivalPrimary, libraryPathKey } from './record-roles.ts'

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
  /** tombstone 复活时挂靠的主记录 id：原副本指向原主，原主指向消失后接替的副本；避免角色在下一轮翻转。 */
  wasDuplicateOf?: string
  /** 消失或确定性排除后保留的 tombstone：不参与书目，恢复文件可按路径或内容键复用其 id。 */
  vanished?: boolean
  /** 连续非权限读取失败轮数；达到阈值后转为 tombstone。 */
  unreadableRounds?: number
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

export { findMissingRecordIds } from './probe.ts'

interface ResolvedBook {
  book: Book
  id: string
  inherited?: string
  hadRecord: boolean
  wasCanonical: boolean
}

export interface ReconcileOptions {
  /** 扫描层确认已消失或确定性排除的旧记录 bookId；保留为 tombstone 并释放副本关系。 */
  missingBookIds?: ReadonlySet<string>
  /** 非权限读取失败的旧记录 bookId；连续达到阈值后转为 tombstone。 */
  unreadableBookIds?: ReadonlySet<string>
  /** 当前书库根：改名候选只允许来自该根，避免跨根复用 bookId 覆盖另一书库的记录。 */
  root?: string
}

const UNREADABLE_ROUNDS_TO_RETIRE = 2

/**
 * Reuse an existing bookId when content moves; never auto-merge copies.
 * A duplicate is exposed with duplicateOf and resolved by the user.
 * Only exact content keys decide content equality and duplicate relations.
 * `legacyKeys` maps scanned paths to their pre-full-hash keys and is only used
 * for rename/move migration of old index records.
 * Vanished or deterministically excluded records stay as tombstones so restored
 * files can reuse their bookId by path or content key.
 */
export function reconcileBooks(
  books: readonly Book[],
  index: LibraryIndex,
  legacyKeys?: ReadonlyMap<string, string>,
  options: ReconcileOptions = {},
): Book[] {
  const currentPaths = new Set(books.map(book => libraryPathKey(book.path)))
  const original = Object.values(index.records)
  const originalById = new Map(original.map(record => [record.bookId, record]))
  const byPath = new Map<string, LibraryRecord>()
  for (const record of original) {
    const key = libraryPathKey(record.path)
    if (!byPath.has(key)) byPath.set(key, record)
  }
  const claimed = new Set<string>()
  // 本轮已占用的 bookId：既有记录键与已分配的回退 id，重复键会覆盖索引里的另一条记录。
  const occupied = new Set(Object.keys(index.records))
  const allocateId = (book: Book): string => {
    if (!occupied.has(book.id)) {
      occupied.add(book.id)
      return book.id
    }
    const base = bookIdFor(`${book.path}\0${book.contentKey}`)
    let id = base
    for (let suffix = 2; occupied.has(id); suffix += 1) id = `${base}-${suffix}`
    occupied.add(id)
    return id
  }
  const findRename = (contentKey: string): LibraryRecord | undefined => {
    const candidates = original.filter(record =>
      record.contentKey === contentKey
      && !currentPaths.has(libraryPathKey(record.path))
      && (options.root === undefined || isWithin(options.root, record.path))
      && !claimed.has(record.bookId))
    const active = candidates.filter(record => !record.vanished)
    return active.find(record => !record.duplicateOf) ?? active[0]
      ?? candidates.find(record => !record.duplicateOf) ?? candidates[0]
  }
  // 原主消失后由存活副本接替 canonical；复活该 tombstone 时挂靠继任主记录（兼容旧索引时兜底）。

  // 第一遍：路径、精确键、旧采样键只负责解析 id 并保留原 duplicateOf（tombstone 复活继承 wasDuplicateOf），
  // 全部迁移完成后再判内容相等。
  const resolved: ResolvedBook[] = books.map(book => {
    const pathRecord = byPath.get(libraryPathKey(book.path))
    if (pathRecord) {
      claimed.add(pathRecord.bookId)
      return {
        book,
        id: pathRecord.bookId,
        inherited: pathRecord.duplicateOf ?? pathRecord.wasDuplicateOf
          ?? findRevivalPrimary(pathRecord, book.contentKey, original, currentPaths, claimed, options.root),
        hadRecord: true,
        wasCanonical: !pathRecord.duplicateOf && !pathRecord.vanished,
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
        inherited: renamed.duplicateOf ?? renamed.wasDuplicateOf
          ?? findRevivalPrimary(renamed, book.contentKey, original, currentPaths, claimed, options.root),
        hadRecord: true,
        wasCanonical: !renamed.duplicateOf && !renamed.vanished,
      }
    }
    return { book, id: allocateId(book), hadRecord: false, wasCanonical: false }
  })

  const resolvedById = new Map(resolved.map(item => [item.id, item]))
  const vanished = new Set([...(options.missingBookIds ?? [])].filter(id => !resolvedById.has(id)))
  const unreadable = new Set(options.unreadableBookIds ?? [])
  for (const record of original) {
    if (resolvedById.has(record.bookId) || vanished.has(record.bookId) || record.vanished) continue
    if (!unreadable.has(record.bookId)) {
      delete record.unreadableRounds
      continue
    }
    const rounds = (record.unreadableRounds ?? 0) + 1
    if (rounds >= UNREADABLE_ROUNDS_TO_RETIRE) vanished.add(record.bookId)
    else record.unreadableRounds = rounds
  }
  // 统一消失策略：确认消失或确定性排除的旧记录保留为 tombstone（bookId/contentKey/path），
  // 清空副本关系供恢复时按路径或内容键复用原 id；原主副身份记录在 wasDuplicateOf，复活时继承。
  // 消失轮结束后再把接替主身份的活跃记录写入 wasDuplicateOf，让复活记录挂靠它。

  for (const bookId of vanished) {
    const record = index.records[bookId]
    if (!record) continue
    record.vanished = true
    if (record.duplicateOf !== undefined) record.wasDuplicateOf = record.duplicateOf
    delete record.duplicateOf
    delete record.unreadableRounds
  }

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
  const waitsForUnscanned = (item: ResolvedBook): boolean => {
    if (item.inherited === undefined) return false
    const target = originalById.get(item.inherited)
    return Boolean(target && target.bookId !== item.id && !target.vanished && !resolvedById.has(item.inherited) && !vanished.has(item.inherited))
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

  // 所有活动记录都必须指向仍存在且内容精确相同的目标；tombstone 或确认消失的目标释放关系。
  // 未扫描任一侧时 key 可能分属旧采样与全量两代，保留关系等待下一轮；仅双方本轮确认且内容不同时清空。
  const scannedIds = new Set(resolvedById.keys())
  for (const record of Object.values(index.records)) {
    if (!record.duplicateOf) continue
    const target = index.records[record.duplicateOf]
    if (!target || record.vanished || target.vanished || target.bookId === record.bookId || vanished.has(target.bookId)) {
      delete record.duplicateOf
      continue
    }
    if (target.contentKey === record.contentKey) continue
    if (scannedIds.has(record.bookId) && scannedIds.has(target.bookId)) {
      delete record.duplicateOf
    }
  }

  // tombstone 持久记录消失后接替主身份的活跃记录；复活时优先挂靠它（wasDuplicateOf 复用），
  // 这样原主复活不会仅因 mtime 更新在下一轮重新抢回 canonical。
  assignPromotedSuccessors(index, vanished, options.root)

  return resolved.map(item => {
    const duplicateOf = index.records[item.id].duplicateOf
    return {
      ...item.book,
      id: item.id,
      contentKey: item.book.contentKey,
      ...(duplicateOf ? { duplicateOf } : {}),
    }
  }).sort((left, right) => right.mtimeMs - left.mtimeMs || left.path.localeCompare(right.path))
}
