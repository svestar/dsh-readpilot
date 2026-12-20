import type { LibraryIndex, LibraryRecord } from './index-store.ts'
import { isWithin } from './probe.ts'

/** 路径比较键：Windows 大小写不敏感，仅大小写改名必须视为同一路径。 */
export function libraryPathKey(path: string): string {
  return process.platform === 'win32' ? path.toLowerCase() : path
}

/**
 * 原主消失后由存活副本接替 canonical；复活该 tombstone 时返回应挂靠的继任主记录 id。
 * 同时兼容修复前生成、缺少 wasDuplicateOf 的旧索引：未扫描的活跃同内容主记录可直接作为继承目标。
 */
export function findRevivalPrimary(
  record: LibraryRecord,
  contentKey: string,
  original: readonly LibraryRecord[],
  currentPaths: ReadonlySet<string>,
  claimed: ReadonlySet<string>,
  root?: string,
): string | undefined {
  if (!record.vanished) return undefined
  return original
    .filter(other =>
      other.bookId !== record.bookId
      && !other.vanished
      && other.duplicateOf === undefined
      && other.contentKey === contentKey
      && !currentPaths.has(libraryPathKey(other.path))
      && (root === undefined || isWithin(root, other.path))
      && !claimed.has(other.bookId))
    .sort((left, right) => left.bookId.localeCompare(right.bookId))[0]?.bookId
}

/**
 * tombstone 持久记录消失后接替主身份的活跃记录，复活时优先挂靠它，避免原主按新 mtime 抢回 canonical。
 * 只在同一书库根内配对：tombstone 与继任主记录都必须位于当前根，跨根同内容书不得互相挂靠。
 */
export function assignPromotedSuccessors(index: LibraryIndex, vanished: ReadonlySet<string>, root?: string): void {
  const inRoot = (path: string): boolean => root === undefined || isWithin(root, path)
  const activePrimaries = Object.values(index.records)
    .filter(record => !record.vanished && record.duplicateOf === undefined && inRoot(record.path))
    .sort((left, right) => left.bookId.localeCompare(right.bookId))
  for (const bookId of vanished) {
    const record = index.records[bookId]
    if (!record?.vanished || !inRoot(record.path)) continue
    const successor = activePrimaries.find(other => other.bookId !== bookId && other.contentKey === record.contentKey)
    if (successor) record.wasDuplicateOf = successor.bookId
  }
}
