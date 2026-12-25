import { randomBytes } from 'node:crypto'
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { NoteBookRef, NoteFileContent, NoteFileRecord, NoteHistoryEntry } from '../../../../shared/contracts/notes.ts'
import {
  HISTORY_COMMITTED_FILE, HISTORY_DIR, HISTORY_DOC_FILE, HISTORY_ID_PATTERN, NOTE_ID_PATTERN, NoteFileError,
  assertHistoryId, assertInside, assertNoLinkedPath, assertNoteId, atomicWrite, isNotFound, parseFrontMatter,
} from './paths.ts'
import {
  defaultReadText, historyStamp, legacyMatchesNote, loadSnapshot, readBoundDoc, readSnapshots, snapshotContent,
  snapshotIdentityMatches, snapshotMatches, type ReadText, type RenameFile,
} from './snapshots.ts'

export function historyDirOf(dir: string, noteId: string): string {
  const historyDir = join(dir, HISTORY_DIR)
  const target = join(historyDir, assertNoteId(noteId))
  assertInside(historyDir, target)
  return target
}
export type RemoveHistoryDir = (path: string) => Promise<void>
const defaultRemoveDir: RemoveHistoryDir = path => rm(path, { recursive: true, force: true })

export interface HistoryBinding {
  /** 历史目录绑定的文档代次；null 表示没有可沿用的代次。 */
  docId: string | null
  /** 历史目录仍需保留（无绑定、待恢复隐藏笔记或旧快照），不能按残留清理。 */
  keep: boolean
  /** 写入时是否允许暂存替换该目录；待恢复隐藏笔记归属未定时为 false。 */
  stage: boolean
}

// 历史目录仍归待恢复隐藏笔记使用的笔记对象；只存在于内存，不写入 front-matter。
const KEPT_HISTORY = new WeakSet<NoteFileRecord>()

export function protectKeptHistory(note: NoteFileRecord): void {
  KEPT_HISTORY.add(note)
}

/** 历史目录能否在写入时暂存替换；待恢复隐藏笔记归属确定前为 false。 */
export function historyWritable(note: NoteFileRecord): boolean {
  return !KEPT_HISTORY.has(note)
}

// 待恢复隐藏笔记的归属：只有指向本笔记或无法判定时才保留历史目录，避免整书残留互相阻断。
async function pendingHiddenOwner(bookDir: string, noteId: string, readText: ReadText): Promise<'self' | 'other' | 'unknown'> {
  let names: string[]
  try {
    names = await readdir(bookDir)
  } catch {
    return 'unknown'
  }
  let owner: 'self' | 'other' | 'unknown' = 'other'
  for (const name of names) {
    if (!name.startsWith('.removing-') || !name.endsWith('.tmp')) continue
    let raw: string
    try {
      raw = await readText(join(bookDir, name))
    } catch (error) {
      if (isNotFound(error)) continue
      return 'unknown'
    }
    const id = parseFrontMatter(raw).meta.id
    if (id === noteId) return 'self'
    if (!id || !NOTE_ID_PATTERN.test(id)) owner = 'unknown'
  }
  return owner
}

export async function bindHistoryDoc(historyDir: string, note: NoteFileRecord, readText: ReadText = defaultReadText): Promise<HistoryBinding> {
  await assertNoLinkedPath(dirname(dirname(historyDir)), historyDir, '笔记历史目录是符号链接或联接，不能继续操作')
  const bound = await readBoundDoc(historyDir, readText)
  // 无绑定的目录只可能来自升级前数据，保留为可恢复副本，残留由列表 GC 按可见笔记回收。
  if (!bound) return { docId: null, keep: true, stage: true }
  const metas = await readSnapshots(historyDir, readText)
  if (metas.some(meta => snapshotMatches(meta, note, bound))) return { docId: bound, keep: false, stage: true }
  // 升级前缺 docId 的同文档快照：绑定成立并可继续沿用该代次，旧快照在列表里隐藏并保留。
  if (metas.some(meta => snapshotIdentityMatches(meta, note) && !meta.docId)) return { docId: bound, keep: false, stage: true }
  // 快照不匹配：与本笔记相关或归属不明的待恢复隐藏笔记仍可能用到该目录，写入时也不得暂存替换。
  if (await pendingHiddenOwner(dirname(dirname(historyDir)), note.id, readText) !== 'other') {
    return { docId: null, keep: true, stage: false }
  }
  await rm(historyDir, { recursive: true, force: true }).catch(error => {
    throw new NoteFileError('invalid-note', '笔记历史清理失败', { cause: error })
  })
  return { docId: null, keep: false, stage: true }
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
  maxHistory, requireNote, readContent, readText = defaultReadText, renameFile = rename, removeDir = defaultRemoveDir,
}: NoteHistoryDependencies) {
  let lastSnapshotAt = 0

  // 历史目录绑定到文档代次；旧数据无标记且笔记无 docId 时，快照身份必须与当前笔记一致。
  async function historyBound(historyDir: string, note: NoteFileRecord, docId?: string): Promise<boolean> {
    await assertNoLinkedPath(dirname(dirname(historyDir)), historyDir, '笔记历史目录是符号链接或联接，不能继续操作')
    const bound = await readBoundDoc(historyDir, readText)
    if (bound === null) {
      if (docId) return false
      return legacyMatchesNote(historyDir, note, readText)
    }
    if (bound === docId) return true
    // 绑定存在但本笔记缺 docId（待恢复隐藏笔记、升级前快照）：目录仍可读就按未绑定处理，不阻断读写。
    if (!docId) await readSnapshots(historyDir, readText)
    return false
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
    await assertNoLinkedPath(dir, historyDir, '笔记历史目录是符号链接或联接，不能继续操作')
    const bound = await historyBound(historyDir, note, docId)
    const staged = `${historyDir}.stale-${randomBytes(4).toString('hex')}`
    let moved = false
    if (!bound) {
      try {
        await renameFile(historyDir, staged)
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
      await writeFile(file, snapshotContent(note, docId, raw), 'utf8')
    } catch (error) {
      let message = error instanceof NoteFileError ? error.message : '笔记历史写入失败'
      if (!bound) {
        const failures: string[] = []
        const errors: unknown[] = [error]
        try {
          await removeDir(historyDir)
        } catch (cleanupError) { failures.push('清理新历史失败'); errors.push(cleanupError) }
        if (moved) {
          try {
            await renameFile(staged, historyDir)
          } catch (restoreError) { failures.push('恢复旧历史失败'); errors.push(restoreError) }
        }
        if (failures.length > 0) message = `${message}（回滚失败：${failures.join('、')}）`
        throw new NoteFileError('invalid-note', message, { cause: new AggregateError(errors, message) })
      }
      throw error instanceof NoteFileError ? error : new NoteFileError('invalid-note', message, { cause: error })
    }
    // 提交点：新快照已写入。旧代次整体暂存后标记为可回收，删除失败不回滚，由列表垃圾回收。
    if (moved) {
      await writeFile(join(staged, HISTORY_COMMITTED_FILE), 'committed\n', 'utf8').catch(() => {})
      await removeDir(staged).catch(() => {})
    }
    let entries: string[]
    try {
      entries = await readdir(historyDir)
    } catch (error) {
      if (isNotFound(error)) return
      throw new NoteFileError('invalid-note', '笔记历史不可读', { cause: error })
    }
    const sorted = entries.filter(name => name.endsWith('.md')).sort()
    const current: string[] = []
    for (const name of sorted) {
      const loaded = await loadSnapshot(join(historyDir, name), readText)
      if (!loaded) continue
      if (snapshotMatches(parseFrontMatter(loaded.raw).meta, note, docId)) current.push(name)
    }
    // 只裁剪当前代次可见快照；缺 docId 的升级前快照保留为可恢复副本。
    for (const name of current.slice(0, Math.max(0, current.length - maxHistory))) {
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
