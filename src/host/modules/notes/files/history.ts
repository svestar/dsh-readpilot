import { randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { NoteBookRef, NoteFileContent, NoteFileRecord, NoteHistoryEntry } from '../../../../shared/contracts/notes.ts'
import {
  DOC_ID_PATTERN, HISTORY_DIR, HISTORY_DOC_FILE, HISTORY_ID_PATTERN, NOTE_ID_PATTERN, NoteFileError,
  assertHistoryId, assertInside, assertNoteId, atomicWrite, isNotFound, parseFrontMatter,
} from './paths.ts'

export function historyStamp(id: string, mtime: number): number {
  const stamp = Number(/^(\d+)-/.exec(id)?.[1] ?? NaN)
  return Number.isFinite(stamp) && stamp > 0 ? stamp : mtime
}
export function historyDirOf(dir: string, noteId: string): string {
  const historyDir = join(dir, HISTORY_DIR)
  const target = join(historyDir, assertNoteId(noteId))
  assertInside(historyDir, target)
  return target
}
type ReadText = (path: string) => Promise<string>
type RenameFile = (from: string, to: string) => Promise<void>
export type RemoveHistoryDir = (path: string) => Promise<void>
const defaultReadText: ReadText = path => readFile(path, 'utf8')
const defaultRemoveDir: RemoveHistoryDir = path => rm(path, { recursive: true, force: true })
const TRASH_DIR_PATTERN = /^([A-Za-z0-9_-]{1,64})\.(?:removing|stale)-[0-9a-f]+$/

export async function readBoundDoc(historyDir: string, readText: ReadText = defaultReadText): Promise<string | null> {
  let raw: string
  try {
    raw = await readText(join(historyDir, HISTORY_DOC_FILE))
  } catch (error) {
    if (isNotFound(error)) return null
    throw new NoteFileError('invalid-note', '笔记历史绑定不可读', { cause: error })
  }
  const bound = raw.trim()
  if (!DOC_ID_PATTERN.test(bound)) throw new NoteFileError('invalid-note', '笔记历史绑定无效')
  return bound
}
function snapshotMatches(meta: Record<string, string>, note: NoteFileRecord, docId?: string): boolean {
  const identity = meta.id === note.id && meta.kind === note.kind && meta.bookId === note.bookId && Number(meta.created) === note.createdAt
  return identity && (!docId || !meta.docId || meta.docId === docId)
}
async function loadSnapshot(path: string, readText: ReadText) {
  try {
    const raw = await readText(path)
    return { raw, info: await stat(path) }
  } catch (error) {
    if (isNotFound(error)) return null
    throw new NoteFileError('invalid-note', '笔记历史不可读', { cause: error })
  }
}
async function readSnapshots(historyDir: string, readText: ReadText): Promise<Record<string, string>[]> {
  let names: string[]
  try {
    names = await readdir(historyDir)
  } catch (error) {
    if (isNotFound(error)) return []
    throw new NoteFileError('invalid-note', '笔记历史绑定不可读', { cause: error })
  }
  const metas: Record<string, string>[] = []
  for (const name of names) {
    if (!HISTORY_ID_PATTERN.test(name)) continue
    const loaded = await loadSnapshot(join(historyDir, name), readText)
    if (loaded) metas.push(parseFrontMatter(loaded.raw).meta)
  }
  return metas
}
async function legacyMatchesNote(historyDir: string, note: NoteFileRecord, readText: ReadText): Promise<boolean> {
  const metas = await readSnapshots(historyDir, readText)
  return metas.length > 0 && metas.every(meta => snapshotMatches(meta, note))
}
export async function bindHistoryDoc(historyDir: string, note: NoteFileRecord, readText: ReadText = defaultReadText): Promise<string | null> {
  const bound = await readBoundDoc(historyDir, readText)
  if (!bound) return null
  const metas = await readSnapshots(historyDir, readText)
  if (metas.some(meta => meta.docId === bound && snapshotMatches(meta, note))) return bound
  await rm(historyDir, { recursive: true, force: true }).catch(error => {
    throw new NoteFileError('invalid-note', '笔记历史清理失败', { cause: error })
  })
  return null
}
export async function pruneOrphanHistories(dir: string, activeIds: Set<string>): Promise<void> {
  const historyRoot = join(dir, HISTORY_DIR)
  let entries
  try {
    entries = await readdir(historyRoot, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const trash = TRASH_DIR_PATTERN.exec(entry.name)
    if (trash) {
      if (!activeIds.has(trash[1])) await rm(join(historyRoot, entry.name), { recursive: true, force: true }).catch(() => {})
      continue
    }
    if (!NOTE_ID_PATTERN.test(entry.name) || activeIds.has(entry.name)) continue
    await rm(join(historyRoot, entry.name), { recursive: true, force: true }).catch(() => {})
  }
}
export async function removeHistoryForNote(historyDir: string, removeDir: RemoveHistoryDir = defaultRemoveDir): Promise<void> {
  try {
    await removeDir(historyDir)
  } catch (error) {
    throw new NoteFileError('invalid-note', '笔记历史清理失败', { cause: error })
  }
}
export interface NoteHistoryDependencies {
  maxHistory: number
  requireNote(book: NoteBookRef, id: string): Promise<{ dir: string; note: NoteFileRecord; docId?: string }>
  readContent(book: NoteBookRef, id: string): Promise<NoteFileContent>
  readText?: ReadText
  renameFile?: RenameFile
  removeDir?: RemoveHistoryDir
}
export function createNoteHistory({
  maxHistory, requireNote, readContent, readText = defaultReadText, renameFile, removeDir = defaultRemoveDir,
}: NoteHistoryDependencies) {
  let lastSnapshotAt = 0

  // 历史目录绑定到文档代次；旧数据无标记且笔记无 docId 时，快照身份必须与当前笔记一致。
  async function historyBound(historyDir: string, note: NoteFileRecord, docId?: string): Promise<boolean> {
    const bound = await readBoundDoc(historyDir, readText)
    if (bound !== null) {
      if (bound === docId) return true
      if (!docId) throw new NoteFileError('invalid-note', '笔记历史绑定未解析')
      return false
    }
    if (docId) return false
    return legacyMatchesNote(historyDir, note, readText)
  }
  async function readHistoryFile(dir: string, note: NoteFileRecord, docId: string | undefined, historyId: string) {
    const id = assertHistoryId(historyId)
    const historyDir = historyDirOf(dir, note.id)
    const path = join(historyDir, id)
    assertInside(historyDir, path)
    if (!(await historyBound(historyDir, note, docId))) throw new NoteFileError('history-not-found', '历史版本不存在')
    const loaded = await loadSnapshot(path, readText)
    if (!loaded) throw new NoteFileError('history-not-found', '历史版本不存在')
    if (!snapshotMatches(parseFrontMatter(loaded.raw).meta, note, docId)) throw new NoteFileError('history-not-found', '历史版本不存在')
    return { id, raw: loaded.raw, createdAt: historyStamp(id, loaded.info.mtimeMs) }
  }
  // 同一毫秒内的多次快照也要有稳定顺序，恢复才能准确按时间排序。
  function nextSnapshotStamp(): number {
    lastSnapshotAt = Math.max(Date.now(), lastSnapshotAt + 1)
    return lastSnapshotAt
  }
  async function writeHistory(dir: string, note: NoteFileRecord, docId: string | undefined, raw: string, maxHistory: number): Promise<void> {
    const historyDir = join(dir, HISTORY_DIR, note.id)
    const bound = await historyBound(historyDir, note, docId)
    const staged = `${historyDir}.stale-${randomBytes(4).toString('hex')}`
    let moved = false
    if (!bound) {
      try {
        await rename(historyDir, staged)
        moved = true
      } catch (error) {
        if (!isNotFound(error)) throw new NoteFileError('invalid-note', '笔记历史绑定写入失败', { cause: error })
      }
    }
    try {
      await mkdir(historyDir, { recursive: true })
      if (!bound && docId) {
        await atomicWrite(join(historyDir, HISTORY_DOC_FILE), docId, renameFile).catch(error => {
          throw new NoteFileError('invalid-note', '笔记历史绑定写入失败', { cause: error })
        })
      }
      const file = join(historyDir, `${nextSnapshotStamp()}-${randomBytes(3).toString('hex')}.md`)
      await writeFile(file, raw, 'utf8')
      if (moved) {
        try {
          await removeDir(staged)
        } catch (error) {
          throw new NoteFileError('invalid-note', '笔记历史清理失败', { cause: error })
        }
      }
    } catch (error) {
      let message = error instanceof NoteFileError ? error.message : '笔记历史写入失败'
      if (!bound) {
        const failures: string[] = []
        const errors: unknown[] = [error]
        try {
          await rm(historyDir, { recursive: true, force: true })
        } catch (cleanupError) { failures.push('清理新历史失败'); errors.push(cleanupError) }
        if (moved) {
          try {
            await rename(staged, historyDir)
          } catch (restoreError) { failures.push('恢复旧历史失败'); errors.push(restoreError) }
        }
        if (failures.length > 0) message = `${message}（回滚失败：${failures.join('、')}）`
        throw new NoteFileError('invalid-note', message, { cause: new AggregateError(errors, message) })
      }
      throw error instanceof NoteFileError ? error : new NoteFileError('invalid-note', message, { cause: error })
    }
    let entries: string[]
    try {
      entries = await readdir(historyDir)
    } catch (error) {
      if (isNotFound(error)) return
      throw new NoteFileError('invalid-note', '笔记历史不可读', { cause: error })
    }
    const sorted = entries.filter(name => name.endsWith('.md')).sort()
    for (const name of sorted.slice(0, Math.max(0, sorted.length - maxHistory))) {
      try {
        await rm(join(historyDir, name), { force: true })
      } catch (error) {
        throw new NoteFileError('invalid-note', '笔记历史清理失败', { cause: error })
      }
    }
  }
  async function listHistory(book: NoteBookRef, noteId: string): Promise<NoteHistoryEntry[]> {
    const { dir, note, docId } = await requireNote(book, assertNoteId(noteId))
    const historyDir = historyDirOf(dir, note.id)
    if (!(await historyBound(historyDir, note, docId))) return []
    let names: string[]
    try {
      names = await readdir(historyDir)
    } catch (error) {
      if (isNotFound(error)) return []
      throw new NoteFileError('invalid-note', '笔记历史不可读', { cause: error })
    }
    const entries: NoteHistoryEntry[] = []
    for (const name of names) {
      if (!HISTORY_ID_PATTERN.test(name)) continue
      const path = join(historyDir, name)
      assertInside(historyDir, path)
      const loaded = await loadSnapshot(path, readText)
      if (!loaded) continue
      const parsed = parseFrontMatter(loaded.raw)
      if (!snapshotMatches(parsed.meta, note, docId)) continue
      entries.push({ id: name, createdAt: historyStamp(name, loaded.info.mtimeMs), characters: parsed.body.length })
    }
    entries.sort((left, right) => left.createdAt !== right.createdAt
      ? right.createdAt - left.createdAt
      : left.id < right.id ? 1 : left.id > right.id ? -1 : 0)
    return entries.slice(0, maxHistory)
  }
  async function readHistory(book: NoteBookRef, noteId: string, historyId: string): Promise<{ id: string; body: string; content: string; createdAt: number; characters: number }> {
    const { dir, note, docId } = await requireNote(book, assertNoteId(noteId))
    const snapshot = await readHistoryFile(dir, note, docId, historyId)
    const body = parseFrontMatter(snapshot.raw).body
    return { id: snapshot.id, body, content: snapshot.raw, createdAt: snapshot.createdAt, characters: body.length }
  }
  async function restoreHistory(book: NoteBookRef, noteId: string, historyId: string): Promise<NoteFileContent> {
    const { dir, note, docId } = await requireNote(book, assertNoteId(noteId))
    const snapshot = await readHistoryFile(dir, note, docId, historyId)
    const path = join(dir, note.fileName)
    assertInside(dir, path)
    let currentRaw: string
    try {
      currentRaw = await readText(path)
    } catch {
      throw new NoteFileError('note-not-found', '笔记不存在')
    }
    await writeHistory(dir, note, docId, currentRaw, maxHistory)
    await atomicWrite(path, snapshot.raw)
    return readContent(book, note.id)
  }
  async function removeHistory(book: NoteBookRef, noteId: string, historyId: string): Promise<boolean> {
    const { dir, note, docId } = await requireNote(book, assertNoteId(noteId))
    const historyDir = historyDirOf(dir, note.id)
    const id = assertHistoryId(historyId)
    const path = join(historyDir, id)
    assertInside(historyDir, path)
    if (!(await historyBound(historyDir, note, docId))) return false
    const loaded = await loadSnapshot(path, readText)
    if (!loaded) return false
    if (!snapshotMatches(parseFrontMatter(loaded.raw).meta, note, docId)) return false
    try { await rm(path, { force: true }) } catch (error) { throw new NoteFileError('invalid-note', '笔记历史清理失败', { cause: error }) }
    return true
  }
  async function clearHistory(book: NoteBookRef, noteId: string): Promise<number> {
    const { dir, note, docId } = await requireNote(book, assertNoteId(noteId))
    const historyDir = historyDirOf(dir, note.id)
    if (!(await historyBound(historyDir, note, docId))) return 0
    let names: string[]
    try {
      names = await readdir(historyDir)
    } catch (error) {
      if (isNotFound(error)) return 0
      throw new NoteFileError('invalid-note', '笔记历史不可读', { cause: error })
    }
    let removed = 0
    for (const name of names.filter(item => HISTORY_ID_PATTERN.test(item))) {
      const path = join(historyDir, name)
      const loaded = await loadSnapshot(path, readText)
      if (!loaded) continue
      if (!snapshotMatches(parseFrontMatter(loaded.raw).meta, note, docId)) continue
      try { await rm(path, { force: true }) } catch (error) { throw new NoteFileError('invalid-note', '笔记历史清理失败', { cause: error }) }
      removed += 1
    }
    return removed
  }
  return { writeHistory, listHistory, readHistory, restoreHistory, removeHistory, clearHistory }
}
