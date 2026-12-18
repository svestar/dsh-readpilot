import { randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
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

const defaultReadText: ReadText = path => readFile(path, 'utf8')

export async function readBoundDoc(historyDir: string, readText: ReadText = defaultReadText): Promise<string | null> {
  let raw: string
  try {
    raw = await readText(join(historyDir, HISTORY_DOC_FILE))
  } catch (error) {
    if (isNotFound(error)) return null
    throw new NoteFileError('invalid-note', '笔记历史绑定不可读')
  }
  const bound = raw.trim()
  if (!DOC_ID_PATTERN.test(bound)) throw new NoteFileError('invalid-note', '笔记历史绑定无效')
  return bound
}

function snapshotMatches(meta: Record<string, string>, note: NoteFileRecord): boolean {
  return meta.id === note.id && meta.kind === note.kind && meta.bookId === note.bookId && Number(meta.created) === note.createdAt
}

async function readSnapshots(historyDir: string, readText: ReadText): Promise<Record<string, string>[]> {
  let names: string[]
  try {
    names = await readdir(historyDir)
  } catch (error) {
    if (isNotFound(error)) return []
    throw new NoteFileError('invalid-note', '笔记历史绑定不可读')
  }
  const metas: Record<string, string>[] = []
  for (const name of names) {
    if (!HISTORY_ID_PATTERN.test(name)) continue
    let raw: string
    try {
      raw = await readText(join(historyDir, name))
    } catch {
      throw new NoteFileError('invalid-note', '笔记历史绑定不可读')
    }
    metas.push(parseFrontMatter(raw).meta)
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
  await rm(historyDir, { recursive: true, force: true }).catch(() => {})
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
    if (!entry.isDirectory() || !NOTE_ID_PATTERN.test(entry.name) || activeIds.has(entry.name)) continue
    await rm(join(historyRoot, entry.name), { recursive: true, force: true }).catch(() => {})
  }
}

export type RemoveHistoryDir = (path: string) => Promise<void>

export async function removeHistoryForNote(
  historyDir: string,
  removeDir: RemoveHistoryDir = path => rm(path, { recursive: true, force: true }),
): Promise<void> {
  try {
    await removeDir(historyDir)
  } catch {
    throw new NoteFileError('invalid-note', '笔记历史清理失败')
  }
}

export interface NoteHistoryDependencies {
  maxHistory: number
  requireNote(book: NoteBookRef, id: string): Promise<{ dir: string; note: NoteFileRecord; docId?: string }>
  readContent(book: NoteBookRef, id: string): Promise<NoteFileContent>
  readText?: ReadText
  renameFile?: RenameFile
}

export function createNoteHistory({ maxHistory, requireNote, readContent, readText = defaultReadText, renameFile }: NoteHistoryDependencies) {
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

  async function readHistoryFile(
    dir: string,
    note: NoteFileRecord,
    docId: string | undefined,
    historyId: string,
  ): Promise<{ id: string; raw: string; createdAt: number }> {
    const id = assertHistoryId(historyId)
    const historyDir = historyDirOf(dir, note.id)
    const path = join(historyDir, id)
    assertInside(historyDir, path)
    if (!(await historyBound(historyDir, note, docId))) throw new NoteFileError('history-not-found', '历史版本不存在')
    let raw: string
    let info
    try {
      raw = await readText(path)
      info = await stat(path)
    } catch (error) {
      if (isNotFound(error)) throw new NoteFileError('history-not-found', '历史版本不存在')
      throw new NoteFileError('invalid-note', '笔记历史不可读')
    }
    return { id, raw, createdAt: historyStamp(id, info.mtimeMs) }
  }

  // 同一毫秒内的多次快照也要有稳定顺序，恢复才能准确按时间排序。
  function nextSnapshotStamp(): number {
    lastSnapshotAt = Math.max(Date.now(), lastSnapshotAt + 1)
    return lastSnapshotAt
  }

  async function writeHistory(
    dir: string,
    note: NoteFileRecord,
    docId: string | undefined,
    raw: string,
    maxHistory: number,
  ): Promise<void> {
    const historyDir = join(dir, HISTORY_DIR, note.id)
    if (!(await historyBound(historyDir, note, docId))) {
      await mkdir(historyDir, { recursive: true })
      if (docId) {
        await atomicWrite(join(historyDir, HISTORY_DOC_FILE), docId, renameFile).catch(() => {
          throw new NoteFileError('invalid-note', '笔记历史绑定写入失败')
        })
      }
      for (const name of await readdir(historyDir)) {
        if (docId && name === HISTORY_DOC_FILE) continue
        await rm(join(historyDir, name), { recursive: true, force: true })
      }
    } else {
      await mkdir(historyDir, { recursive: true })
    }
    const file = join(historyDir, `${nextSnapshotStamp()}-${randomBytes(3).toString('hex')}.md`)
    await writeFile(file, raw, 'utf8')
    let entries
    try {
      entries = await readdir(historyDir)
    } catch (error) {
      if (isNotFound(error)) return
      throw error
    }
    const sorted = entries.filter(name => name.endsWith('.md')).sort()
    for (const name of sorted.slice(0, Math.max(0, sorted.length - maxHistory))) {
      await rm(join(historyDir, name), { force: true })
    }
  }

  async function listHistory(book: NoteBookRef, noteId: string): Promise<NoteHistoryEntry[]> {
    const { dir, note, docId } = await requireNote(book, assertNoteId(noteId))
    const historyDir = historyDirOf(dir, note.id)
    if (!(await historyBound(historyDir, note, docId))) return []
    let names
    try {
      names = await readdir(historyDir)
    } catch (error) {
      if (isNotFound(error)) return []
      throw new NoteFileError('invalid-note', '笔记历史不可读')
    }
    const entries: NoteHistoryEntry[] = []
    for (const name of names) {
      if (!HISTORY_ID_PATTERN.test(name)) continue
      const path = join(historyDir, name)
      assertInside(historyDir, path)
      let raw: string
      let info
      try {
        raw = await readText(path)
        info = await stat(path)
      } catch (error) {
        if (isNotFound(error)) continue
        throw new NoteFileError('invalid-note', '笔记历史不可读')
      }
      entries.push({
        id: name,
        createdAt: historyStamp(name, info.mtimeMs),
        characters: parseFrontMatter(raw).body.length,
      })
    }
    entries.sort((left, right) => {
      if (left.createdAt !== right.createdAt) return right.createdAt - left.createdAt
      return left.id < right.id ? 1 : left.id > right.id ? -1 : 0
    })
    return entries.slice(0, maxHistory)
  }

  async function readHistory(book: NoteBookRef, noteId: string, historyId: string): Promise<{ id: string; body: string; content: string; createdAt: number; characters: number }> {
    const { dir, note, docId } = await requireNote(book, assertNoteId(noteId))
    const snapshot = await readHistoryFile(dir, note, docId, historyId)
    const body = parseFrontMatter(snapshot.raw).body
    return {
      id: snapshot.id,
      body,
      content: snapshot.raw,
      createdAt: snapshot.createdAt,
      characters: body.length,
    }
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
    try {
      await readText(path)
    } catch (error) {
      if (isNotFound(error)) return false
      throw new NoteFileError('invalid-note', '笔记历史不可读')
    }
    await rm(path, { force: true })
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
      throw new NoteFileError('invalid-note', '笔记历史不可读')
    }
    const ids = names.filter(name => HISTORY_ID_PATTERN.test(name))
    await Promise.all(ids.map(name => rm(join(historyDir, name), { force: true })))
    return ids.length
  }

  return { writeHistory, listHistory, readHistory, restoreHistory, removeHistory, clearHistory }
}
