import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { NoteFileRecord } from '../../../../shared/contracts/notes.ts'
import {
  HISTORY_COMMITTED_FILE, HISTORY_DIR, HISTORY_ID_PATTERN, NOTE_ID_PATTERN, isNotFound, noteDocId,
} from './paths.ts'
import type { PendingRemoval, RecoveryDeps } from './recovery.ts'
import { HISTORY_STAGING_PATTERN } from './migrate.ts'
import {
  legacyMatchesNote, readBoundDoc, readSnapshots, snapshotIdentityMatches, snapshotMatches, type ReadText,
} from './snapshots.ts'

const HISTORY_TRASH_PATTERN = /^([A-Za-z0-9_-]{1,64})\.(removing|stale)-([0-9a-f]+)$/
type Verdict = 'match' | 'mismatch' | 'unknown'

// stat 只把 ENOENT 当作不存在；权限/IO 等错误返回 null，由调用方保守跳过。
async function pathState(path: string): Promise<boolean | null> {
  try {
    await stat(path)
    return true
  } catch (error) {
    return isNotFound(error) ? false : null
  }
}

async function historyDirMatchesNote(historyDir: string, note: NoteFileRecord, readText: ReadText): Promise<Verdict> {
  let bound: string | null
  try {
    bound = await readBoundDoc(historyDir, readText)
  } catch {
    return 'unknown'
  }
  const docId = noteDocId(note)
  if (bound !== null) {
    if (bound !== docId) return 'mismatch'
    try {
      const metas = await readSnapshots(historyDir, readText)
      return metas.some(meta => snapshotMatches(meta, note, docId)) ? 'match' : 'mismatch'
    } catch {
      return 'unknown'
    }
  }
  if (docId) return 'mismatch'
  try {
    return await legacyMatchesNote(historyDir, note, readText) ? 'match' : 'mismatch'
  } catch {
    return 'unknown'
  }
}

async function trashBelongsToNote(trashDir: string, note: NoteFileRecord, readText: ReadText): Promise<Verdict> {
  let bound: string | null
  let metas: Record<string, string>[]
  try {
    bound = await readBoundDoc(trashDir, readText)
    metas = await readSnapshots(trashDir, readText)
  } catch {
    return 'unknown'
  }
  const docId = noteDocId(note)
  if (bound !== null) {
    if (docId) {
      if (bound !== docId) return 'mismatch'
      if (metas.some(meta => snapshotMatches(meta, note, docId))) return 'match'
      // 升级前缺 docId 的同文档快照保留可恢复性，不按残留删除。
      return metas.some(meta => snapshotIdentityMatches(meta, note) && !meta.docId) ? 'match' : 'mismatch'
    }
    return metas.some(meta => meta.docId === bound && snapshotMatches(meta, note, bound)) ? 'match' : 'mismatch'
  }
  if (docId) return 'mismatch'
  return metas.length > 0 && metas.every(meta => snapshotMatches(meta, note)) ? 'match' : 'mismatch'
}

async function staleMatchesIdentity(stalePath: string, note: NoteFileRecord, readText: ReadText): Promise<Verdict> {
  let metas: Record<string, string>[]
  try {
    metas = await readSnapshots(stalePath, readText)
  } catch {
    return 'unknown'
  }
  return metas.length > 0 && metas.every(meta => snapshotMatches(meta, note)) ? 'match' : 'mismatch'
}

async function isCommittedStale(stalePath: string): Promise<boolean | null> {
  try {
    await stat(join(stalePath, HISTORY_COMMITTED_FILE))
    return true
  } catch (error) {
    return isNotFound(error) ? false : null
  }
}

async function hasSnapshots(dir: string): Promise<boolean | null> {
  try {
    const names = await readdir(dir)
    return names.some(name => HISTORY_ID_PATTERN.test(name))
  } catch (error) {
    return isNotFound(error) ? false : null
  }
}

async function handleStale(stalePath: string, historyDir: string, note: NoteFileRecord, deps: RecoveryDeps): Promise<boolean> {
  const committed = await isCommittedStale(stalePath)
  if (committed === null) return true
  if (committed) {
    await rm(stalePath, { recursive: true, force: true }).catch(() => {})
    return false
  }
  const historyExists = await pathState(historyDir)
  if (historyExists === null) return true
  if (historyExists) {
    const verdict = await historyDirMatchesNote(historyDir, note, deps.readText)
    if (verdict === 'unknown') return true
    if (verdict === 'match') {
      await rm(stalePath, { recursive: true, force: true }).catch(() => {})
      return false
    }
    const snapshots = await hasSnapshots(historyDir)
    if (snapshots === null) return true
    if (snapshots) {
      await rm(stalePath, { recursive: true, force: true }).catch(() => {})
      return false
    }
  }
  const identity = await staleMatchesIdentity(stalePath, note, deps.readText)
  if (identity === 'unknown') return true
  if (identity === 'mismatch') {
    await rm(stalePath, { recursive: true, force: true }).catch(() => {})
    return false
  }
  // 未提交的旧代次（写入失败且回滚未完成）：恢复回原位置，保留旧快照的可恢复性。
  try {
    if (historyExists) await rm(historyDir, { recursive: true, force: true })
    await deps.renameFile(stalePath, historyDir)
    return false
  } catch {
    return true
  }
}

async function mergeSnapshots(trashPath: string, historyDir: string, deps: RecoveryDeps): Promise<boolean> {
  let names: string[]
  try {
    names = await readdir(trashPath)
  } catch (error) {
    return !isNotFound(error)
  }
  let uncertain = false
  for (const name of names) {
    if (!HISTORY_ID_PATTERN.test(name)) continue
    const target = join(historyDir, name)
    const present = await pathState(target)
    if (present === null) {
      uncertain = true
      continue
    }
    if (present) continue
    try {
      await deps.renameFile(join(trashPath, name), target)
    } catch {
      uncertain = true
    }
  }
  if (!uncertain) await rm(trashPath, { recursive: true, force: true }).catch(() => {})
  return uncertain
}

async function handleRemoving(
  trashPath: string, noteId: string, tag: string, historyDir: string,
  notesById: Map<string, NoteFileRecord>, pendingTags: Set<string>, pendingIds: Set<string>, deps: RecoveryDeps,
): Promise<boolean> {
  if (pendingTags.has(tag) || pendingIds.has(noteId)) return false
  const note = notesById.get(noteId)
  if (!note) {
    await rm(trashPath, { recursive: true, force: true }).catch(() => {})
    return false
  }
  const verdict = await trashBelongsToNote(trashPath, note, deps.readText)
  if (verdict === 'unknown') return true
  if (verdict === 'mismatch') {
    await rm(trashPath, { recursive: true, force: true }).catch(() => {})
    return false
  }
  const historyExists = await pathState(historyDir)
  if (historyExists === null) return true
  if (!historyExists) {
    try {
      await deps.renameFile(trashPath, historyDir)
      return false
    } catch {
      return true
    }
  }
  return mergeSnapshots(trashPath, historyDir, deps)
}

// 回收历史目录垃圾：读取身份失败时保留目录待重试；只有 ENOENT 或明确身份不符才删除。
export async function reclaimHistoryGarbage(
  dir: string, notes: NoteFileRecord[], pending: PendingRemoval[], deps: RecoveryDeps,
): Promise<boolean> {
  const historyRoot = join(dir, HISTORY_DIR)
  let entries
  try {
    entries = await readdir(historyRoot, { withFileTypes: true })
  } catch (error) {
    return !isNotFound(error)
  }
  if (pending.some(item => !item.id)) return true
  const notesById = new Map(notes.map(note => [note.id, note]))
  const pendingTags = new Set(pending.map(item => item.tag))
  const pendingIds = new Set(pending.flatMap(item => item.id ? [item.id] : []))
  let uncertain = false
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const path = join(historyRoot, entry.name)
    const trash = HISTORY_TRASH_PATTERN.exec(entry.name)
    if (trash) {
      const [, noteId, kind, tag] = trash
      const historyDir = join(historyRoot, noteId)
      if (kind === 'removing') {
        if (await handleRemoving(path, noteId, tag, historyDir, notesById, pendingTags, pendingIds, deps)) uncertain = true
        continue
      }
      if (pendingIds.has(noteId)) continue
      const note = notesById.get(noteId)
      if (!note) {
        await rm(path, { recursive: true, force: true }).catch(() => {})
        continue
      }
      if (await handleStale(path, historyDir, note, deps)) uncertain = true
      continue
    }
    const staging = HISTORY_STAGING_PATTERN.exec(entry.name)
    if (staging) {
      const [, noteId] = staging
      if (pendingIds.has(noteId) || notesById.has(noteId)) {
        uncertain = true
        continue
      }
      await rm(path, { recursive: true, force: true }).catch(() => {})
      continue
    }
    if (!NOTE_ID_PATTERN.test(entry.name) || notesById.has(entry.name) || pendingIds.has(entry.name)) continue
    await rm(path, { recursive: true, force: true }).catch(() => {})
  }
  return uncertain
}
