import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { NoteFileRecord } from '../../../../shared/contracts/notes.ts'
import {
  BOOK_NOTE_FILE, HISTORY_COMMITTED_FILE, HISTORY_DIR, HISTORY_ID_PATTERN, NOTE_ID_PATTERN,
  assertInside, exists, isNotFound, noteDocId, parseFrontMatter, slugify, uniqueFileName,
} from './paths.ts'
import {
  legacyMatchesNote, readBoundDoc, readSnapshots, snapshotMatches, type ReadText, type RenameFile,
} from './snapshots.ts'

const NOTE_TEMP_PATTERN = /^\.removing-([0-9a-f]+)(?:\.(.+))?\.tmp$/
const HISTORY_TRASH_PATTERN = /^([A-Za-z0-9_-]{1,64})\.(removing|stale)-([0-9a-f]+)$/

export interface PendingRemoval {
  tag: string
  id?: string
}
export interface RecoveryDeps {
  readText: ReadText
  renameFile: RenameFile
}
export function noteTempName(fileName: string, tag: string): string {
  return `.removing-${tag}.${fileName}.tmp`
}

function parseNoteTemp(name: string): { tag: string; fileName?: string } | null {
  const match = NOTE_TEMP_PATTERN.exec(name)
  if (!match) return null
  const fileName = match[2]
  const valid = fileName !== undefined && fileName.endsWith('.md') && !fileName.startsWith('.') && !/[\\/]/.test(fileName)
  return { tag: match[1], fileName: valid ? fileName : undefined }
}

async function pickTargetName(dir: string, tempFileName: string | undefined, meta: Record<string, string>): Promise<string> {
  const kind = meta.kind === 'book' || tempFileName === BOOK_NOTE_FILE ? 'book' : 'topic'
  if (tempFileName && !(await exists(join(dir, tempFileName)))) return tempFileName
  if (kind === 'book' && !(await exists(join(dir, BOOK_NOTE_FILE)))) return BOOK_NOTE_FILE
  const base = kind === 'book' ? 'book-recovered' : slugify(meta.title || '未命名')
  return uniqueFileName(dir, base)
}

// 回滚失败留在书目录的隐藏临时笔记：解析元数据后尽量还原原文件名并恢复可见。
export async function recoverHiddenNotes(dir: string, deps: RecoveryDeps): Promise<{ pending: PendingRemoval[]; uncertain: boolean; recovered: string[] }> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => null)
  if (!entries) return { pending: [], uncertain: false, recovered: [] }
  const pending: PendingRemoval[] = []
  const recovered: string[] = []
  let uncertain = false
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const temp = parseNoteTemp(entry.name)
    if (!temp) continue
    const source = join(dir, entry.name)
    assertInside(dir, source)
    let raw: string
    try {
      raw = await deps.readText(source)
    } catch (error) {
      if (isNotFound(error)) continue
      uncertain = true
      pending.push({ tag: temp.tag })
      continue
    }
    const meta = parseFrontMatter(raw).meta
    const id = meta.id && NOTE_ID_PATTERN.test(meta.id) ? meta.id : undefined
    const targetName = await pickTargetName(dir, temp.fileName, meta)
    const target = join(dir, targetName)
    assertInside(dir, target)
    try {
      await deps.renameFile(source, target)
      recovered.push(target)
    } catch {
      pending.push({ tag: temp.tag, id })
    }
  }
  return { pending, uncertain, recovered }
}

async function historyDirMatchesNote(historyDir: string, note: NoteFileRecord, readText: ReadText): Promise<boolean> {
  let bound: string | null
  try { bound = await readBoundDoc(historyDir, readText) } catch { return false }
  const docId = noteDocId(note)
  if (bound !== null) {
    if (bound !== docId) return false
    const metas = await readSnapshots(historyDir, readText).catch(() => [])
    return metas.some(meta => snapshotMatches(meta, note, docId))
  }
  if (docId) return false
  return legacyMatchesNote(historyDir, note, readText).catch(() => false)
}

async function trashBelongsToNote(trashDir: string, note: NoteFileRecord, readText: ReadText): Promise<boolean> {
  let bound: string | null
  try { bound = await readBoundDoc(trashDir, readText) } catch { return false }
  const docId = noteDocId(note)
  const metas = await readSnapshots(trashDir, readText).catch(() => [])
  if (bound !== null) {
    if (docId) return bound === docId && metas.some(meta => snapshotMatches(meta, note, docId))
    return metas.some(meta => meta.docId === bound && snapshotMatches(meta, note, bound))
  }
  if (docId) return false
  return metas.length > 0 && metas.every(meta => snapshotMatches(meta, note))
}

async function staleMatchesIdentity(stalePath: string, note: NoteFileRecord, readText: ReadText): Promise<boolean> {
  const metas = await readSnapshots(stalePath, readText).catch(() => [])
  return metas.length > 0 && metas.every(meta => snapshotMatches(meta, note))
}

async function isCommittedStale(stalePath: string): Promise<boolean> {
  return stat(join(stalePath, HISTORY_COMMITTED_FILE)).then(() => true, () => false)
}

async function hasSnapshots(dir: string): Promise<boolean> {
  const names = await readdir(dir).catch(() => [])
  return names.some(name => HISTORY_ID_PATTERN.test(name))
}

async function handleStale(stalePath: string, historyDir: string, note: NoteFileRecord, deps: RecoveryDeps): Promise<void> {
  if (await isCommittedStale(stalePath)) {
    await rm(stalePath, { recursive: true, force: true }).catch(() => {})
    return
  }
  if (await exists(historyDir)) {
    if (await historyDirMatchesNote(historyDir, note, deps.readText) || await hasSnapshots(historyDir)) {
      await rm(stalePath, { recursive: true, force: true }).catch(() => {})
      return
    }
  }
  if (!(await staleMatchesIdentity(stalePath, note, deps.readText))) {
    await rm(stalePath, { recursive: true, force: true }).catch(() => {})
    return
  }
  // 未提交的旧代次（写入失败且回滚未完成）：恢复回原位置，保留旧快照的可恢复性。
  try {
    if (await exists(historyDir)) await rm(historyDir, { recursive: true, force: true })
    await deps.renameFile(stalePath, historyDir)
  } catch { /* 保留暂存目录等待下次列表重试 */ }
}

async function mergeSnapshots(trashPath: string, historyDir: string, deps: RecoveryDeps): Promise<void> {
  let names: string[]
  try { names = await readdir(trashPath) } catch { return }
  let failed = false
  for (const name of names) {
    if (!HISTORY_ID_PATTERN.test(name)) continue
    const target = join(historyDir, name)
    if (await exists(target)) continue
    try {
      await deps.renameFile(join(trashPath, name), target)
    } catch {
      failed = true
    }
  }
  if (!failed) await rm(trashPath, { recursive: true, force: true }).catch(() => {})
}

async function handleRemoving(
  trashPath: string, noteId: string, tag: string, historyDir: string,
  notesById: Map<string, NoteFileRecord>, pendingTags: Set<string>, pendingIds: Set<string>, deps: RecoveryDeps,
): Promise<void> {
  if (pendingTags.has(tag)) return
  const note = notesById.get(noteId)
  if (!note) {
    if (!pendingIds.has(noteId)) await rm(trashPath, { recursive: true, force: true }).catch(() => {})
    return
  }
  if (!(await trashBelongsToNote(trashPath, note, deps.readText))) {
    await rm(trashPath, { recursive: true, force: true }).catch(() => {})
    return
  }
  if (!(await exists(historyDir))) {
    await deps.renameFile(trashPath, historyDir).catch(() => {})
    return
  }
  await mergeSnapshots(trashPath, historyDir, deps)
}

// 回收历史目录垃圾：.removing-* 按是否属于仍存在的文档判断恢复或删除，.stale-* 按提交标记/新代次回收。
export async function reclaimHistoryGarbage(
  dir: string, notes: NoteFileRecord[], pending: PendingRemoval[], deps: RecoveryDeps,
): Promise<void> {
  const historyRoot = join(dir, HISTORY_DIR)
  let entries
  try {
    entries = await readdir(historyRoot, { withFileTypes: true })
  } catch {
    return
  }
  const notesById = new Map(notes.map(note => [note.id, note]))
  const pendingTags = new Set(pending.map(item => item.tag))
  const pendingIds = new Set(pending.flatMap(item => item.id ? [item.id] : []))
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const path = join(historyRoot, entry.name)
    const trash = HISTORY_TRASH_PATTERN.exec(entry.name)
    if (trash) {
      const [, noteId, kind, tag] = trash
      const historyDir = join(historyRoot, noteId)
      if (kind === 'removing') {
        await handleRemoving(path, noteId, tag, historyDir, notesById, pendingTags, pendingIds, deps)
        continue
      }
      const note = notesById.get(noteId)
      if (!note) {
        if (!pendingIds.has(noteId)) await rm(path, { recursive: true, force: true }).catch(() => {})
        continue
      }
      await handleStale(path, historyDir, note, deps)
      continue
    }
    if (!NOTE_ID_PATTERN.test(entry.name) || notesById.has(entry.name) || pendingIds.has(entry.name)) continue
    await rm(path, { recursive: true, force: true }).catch(() => {})
  }
}
