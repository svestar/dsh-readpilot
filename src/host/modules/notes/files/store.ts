import { randomBytes } from 'node:crypto'
import { readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { NoteBookRef, NoteFileContent, NoteFileKind, NoteFileRecord, NoteHistoryEntry } from '../../../../shared/contracts/notes.ts'
import { enqueueWrite } from '../../../lib/write-queue.ts'
import { reclaimHistoryGarbage } from './gc.ts'
import { bindHistoryDoc, createNoteHistory, historyDirOf, historyWritable, protectKeptHistory, removeHistoryForNote, type RemoveHistoryDir } from './history.ts'
import { noteTempName, recoverHiddenNotes } from './recovery.ts'
import {
  BOOK_NOTE_FILE, MAX_HISTORY, META_CACHE_LIMIT, NoteFileError, assertBookId, assertInside, atomicWrite,
  bodyOf, createDocId, ensureBookDir, exists, findBookDir, hashOf, isNotFound, noteDocId, parseFrontMatter,
  sameDocument, sanitizeTitle, serializeNote, setNoteDocId, slugify, uniqueFileName,
} from './paths.ts'
import { recordOf } from './record.ts'

export interface NoteFileStore {
  list(book: NoteBookRef): Promise<NoteFileRecord[]>
  read(book: NoteBookRef, id: string): Promise<NoteFileContent>
  create(book: NoteBookRef, input: { title?: unknown; kind?: unknown; body?: unknown }): Promise<NoteFileContent>
  write(book: NoteBookRef, id: string, input: { title?: unknown; body?: unknown; baseHash?: unknown }): Promise<NoteFileContent>
  remove(book: NoteBookRef, id: string): Promise<boolean>
  restore(book: NoteBookRef, record: NoteFileRecord, body: string): Promise<NoteFileContent>
  listHistory(book: NoteBookRef, noteId: string): Promise<NoteHistoryEntry[]>
  readHistory(book: NoteBookRef, noteId: string, historyId: string): Promise<{ id: string; body: string; content: string; createdAt: number; characters: number }>
  restoreHistory(book: NoteBookRef, noteId: string, historyId: string): Promise<NoteFileContent>
  removeHistory(book: NoteBookRef, noteId: string, historyId: string): Promise<boolean>
  clearHistory(book: NoteBookRef, noteId: string): Promise<number>
}

export interface NoteFileStoreOptions {
  maxHistory?: number
  readText?: (path: string) => Promise<string>
  removeHistoryDir?: RemoveHistoryDir
  removeNoteFile?: (path: string) => Promise<void>
  renameFile?: (from: string, to: string) => Promise<void>
}

export function createNoteFileStore(root: string, options: NoteFileStoreOptions = {}): NoteFileStore {
  const maxHistory = options.maxHistory ?? MAX_HISTORY
  const readText = options.readText ?? (path => readFile(path, 'utf8'))
  const renameFile = options.renameFile ?? rename
  const removeNoteFile = options.removeNoteFile ?? (path => rm(path, { force: true }))
  const metaCache = new Map<string, { mtimeMs: number; size: number; note: NoteFileRecord }>()

  function withBookLock<T>(bookId: string, task: () => Promise<T>): Promise<T> {
    return enqueueWrite(`${root}::${bookId}`, task)
  }
  async function locked<T>(book: NoteBookRef, task: () => Promise<T>): Promise<T> {
    return withBookLock(assertBookId(book.id), task)
  }

  // 外部编辑器可能剥离 front-matter 的 docId；校验历史绑定属于当前笔记后沿用该代次。绑定不可读或仍需保留时不缓存。
  async function resolveRecord(dir: string, fileName: string, book: NoteBookRef): Promise<{ note: NoteFileRecord; body: string; resolved: boolean } | null> {
    const parsed = await recordOf(dir, fileName, book, readText)
    if (!parsed) return null
    if (noteDocId(parsed.note)) return { ...parsed, resolved: true }
    try {
      const { docId, keep, stage } = await bindHistoryDoc(historyDirOf(dir, parsed.note.id), parsed.note, readText)
      if (docId) setNoteDocId(parsed.note, docId)
      if (!stage) protectKeptHistory(parsed.note)
      return { ...parsed, resolved: docId !== null || !keep }
    } catch (error) {
      if (!(error instanceof NoteFileError)) throw error
      return { ...parsed, resolved: false }
    }
  }

  async function noteRecordOf(dir: string, fileName: string, book: NoteBookRef): Promise<NoteFileRecord | null> {
    const path = join(dir, fileName)
    assertInside(dir, path)
    const info = await stat(path).catch(error => {
      if (!isNotFound(error)) throw error
      metaCache.delete(path)
      return null
    })
    if (!info) return null
    const cached = metaCache.get(path)
    if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) return cached.note
    const parsed = await resolveRecord(dir, fileName, book)
    if (!parsed) { metaCache.delete(path); return null }
    if (!parsed.resolved) { metaCache.delete(path); return parsed.note }
    metaCache.set(path, { mtimeMs: info.mtimeMs, size: info.size, note: parsed.note })
    if (metaCache.size > META_CACHE_LIMIT) {
      const oldest = metaCache.keys().next().value
      if (oldest !== undefined) metaCache.delete(oldest)
    }
    return parsed.note
  }

  async function listUnlocked(book: NoteBookRef): Promise<NoteFileRecord[]> {
    const dir = await findBookDir(root, book.id)
    if (!dir) return []
    const recovery = await recoverHiddenNotes(dir, { readText, renameFile, bookId: book.id })
    for (const path of recovery.recovered) metaCache.delete(path)
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => null)
    if (!entries) return []
    const notes: NoteFileRecord[] = []
    let uncertain = recovery.uncertain
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith('.') || !entry.name.endsWith('.md')) continue
      try {
        const note = await noteRecordOf(dir, entry.name, book)
        if (note) notes.push(note)
      } catch {
        uncertain = true
      }
    }
    if (!uncertain) await reclaimHistoryGarbage(dir, notes, recovery.pending, { readText, renameFile })
    return notes.sort((left, right) => {
      if (left.kind !== right.kind) return left.kind === 'book' ? -1 : 1
      return right.updatedAt - left.updatedAt
    })
  }

  async function requireNote(book: NoteBookRef, id: string): Promise<{ dir: string; note: NoteFileRecord; docId?: string }> {
    const dir = await findBookDir(root, book.id)
    if (!dir) throw new NoteFileError('note-not-found', '笔记不存在')
    for (const note of await listUnlocked(book)) {
      if (note.id === id) return { dir, note, docId: noteDocId(note) }
    }
    throw new NoteFileError('note-not-found', '笔记不存在')
  }

  async function readUnlocked(book: NoteBookRef, id: string): Promise<NoteFileContent> {
    const dir = await findBookDir(root, book.id)
    if (!dir) throw new NoteFileError('note-not-found', '笔记不存在')
    const note = (await listUnlocked(book)).find(item => item.id === id)
    if (!note) throw new NoteFileError('note-not-found', '笔记不存在')
    const parsed = await resolveRecord(dir, note.fileName, book)
    if (!parsed) throw new NoteFileError('note-not-found', '笔记不存在')
    return { note: parsed.note, body: parsed.body, hash: parsed.note.hash }
  }

  async function create(book: NoteBookRef, input: { title?: unknown; kind?: unknown; body?: unknown }): Promise<NoteFileContent> {
    return locked(book, async () => {
      const bookId = book.id
      const kind: NoteFileKind = input.kind === 'book' ? 'book' : 'topic'
      const title = sanitizeTitle(input.title, kind === 'book' ? '整书笔记' : '未命名')
      const dir = await ensureBookDir(root, book)
      const recovery = await recoverHiddenNotes(dir, { readText, renameFile, bookId })
      for (const path of recovery.recovered) metaCache.delete(path)
      const fileName = kind === 'book' ? BOOK_NOTE_FILE : await uniqueFileName(dir, slugify(title))
      const path = join(dir, fileName)
      assertInside(dir, path)
      const id = kind === 'book' ? 'book' : `note-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
      if (recovery.pending.some(item => item.id === id) || await exists(path)) {
        throw new NoteFileError('note-exists', kind === 'book' ? '整书笔记已存在' : '同名笔记已存在')
      }
      const stamp = Date.now()
      const raw = serializeNote({ id, kind, title, bookId, docId: createDocId(), created: stamp, updated: stamp }, bodyOf(input.body ?? `# ${title}\n`))
      await atomicWrite(path, raw)
      metaCache.delete(path)
      return readUnlocked(book, id)
    })
  }

  async function write(book: NoteBookRef, id: string, input: { title?: unknown; body?: unknown; baseHash?: unknown }): Promise<NoteFileContent> {
    return locked(book, async () => {
      const dir = await findBookDir(root, book.id)
      if (!dir) throw new NoteFileError('note-not-found', '笔记不存在')
      const current = (await listUnlocked(book)).find(note => note.id === id) ?? null
      if (!current) throw new NoteFileError('note-not-found', '笔记不存在')
      const path = join(dir, current.fileName)
      assertInside(dir, path)
      const raw = await readFile(path, 'utf8')
      if (typeof input.baseHash === 'string' && input.baseHash && input.baseHash !== hashOf(raw)) {
        throw new NoteFileError('note-conflict', '笔记已被其他编辑修改')
      }
      const parsed = parseFrontMatter(raw)
      const title = sanitizeTitle(input.title ?? parsed.meta.title, current.title)
      const kind: NoteFileKind = current.kind
      let fileName = current.fileName
      if (kind !== 'book' && slugify(title) !== slugify(current.title)) fileName = await uniqueFileName(dir, slugify(title), current.fileName)
      const stamp = Date.now()
      const content = serializeNote({
        id: current.id, kind, title, bookId: book.id, docId: noteDocId(current), created: current.createdAt, updated: stamp,
      }, bodyOf(input.body ?? parsed.body))
      // 历史目录仍归待恢复隐藏笔记时只写正文：暂存替换会丢 .doc 与旧快照。
      if (historyWritable(current)) await history.writeHistory(dir, current, noteDocId(current), raw, maxHistory)
      if (fileName !== current.fileName) {
        const next = join(dir, fileName)
        assertInside(dir, next)
        await rename(path, next)
        metaCache.delete(path)
      }
      const target = join(dir, fileName)
      await atomicWrite(target, content)
      metaCache.delete(target)
      return readUnlocked(book, current.id)
    })
  }

  async function remove(book: NoteBookRef, id: string): Promise<boolean> {
    return locked(book, async () => {
      const dir = await findBookDir(root, book.id)
      if (!dir) return false
      const note = (await listUnlocked(book)).find(item => item.id === id)
      if (!note) return false
      const path = join(dir, note.fileName)
      assertInside(dir, path)
      const historyDir = historyDirOf(dir, note.id)
      const tag = randomBytes(4).toString('hex')
      const noteTemp = join(dir, noteTempName(note.fileName, tag))
      const historyTemp = `${historyDir}.removing-${tag}`
      try {
        await renameFile(path, noteTemp)
      } catch (error) {
        throw new NoteFileError('invalid-note', '笔记删除失败', { cause: error })
      }
      let historyMoved = false
      const rollback = async (): Promise<{ failures: string[]; errors: unknown[] }> => {
        const failures: string[] = []
        const errors: unknown[] = []
        if (historyMoved) {
          try {
            await renameFile(historyTemp, historyDir)
            historyMoved = false
          } catch (error) { failures.push('恢复历史失败'); errors.push(error) }
        }
        try {
          await renameFile(noteTemp, path)
        } catch (error) { failures.push('恢复笔记失败'); errors.push(error) }
        return { failures, errors }
      }
      try {
        historyMoved = await renameFile(historyDir, historyTemp).then(() => true, error => {
          if (isNotFound(error)) return false
          throw new NoteFileError('invalid-note', '笔记历史清理失败', { cause: error })
        })
        await removeNoteFile(noteTemp).catch(error => { throw new NoteFileError('invalid-note', '笔记删除失败', { cause: error }) })
      } catch (error) {
        const { failures, errors } = await rollback()
        if (failures.length > 0) {
          const message = `笔记删除失败（回滚失败：${failures.join('、')}）`
          throw new NoteFileError('invalid-note', message, { cause: new AggregateError([error, ...errors], message) })
        }
        throw error
      }
      // 提交点：笔记与历史都已移出可见命名空间；历史垃圾清理失败由后续列表清理回收，不回滚已删除笔记。
      if (historyMoved) await removeHistoryForNote(historyTemp, options.removeHistoryDir).catch(() => {})
      metaCache.delete(path)
      return true
    })
  }

  const history = createNoteHistory({
    maxHistory, requireNote, readContent: readUnlocked, readText, renameFile, removeDir: options.removeHistoryDir,
  })

  async function restore(book: NoteBookRef, record: NoteFileRecord, body: string): Promise<NoteFileContent> {
    return locked(book, async () => {
      const dir = await ensureBookDir(root, book)
      const notes = await listUnlocked(book)
      const sameId = notes.filter(note => note.id === record.id)
      const sameFile = notes.find(note => note.fileName === record.fileName) ?? null
      if (sameFile && sameFile.id !== record.id) throw new NoteFileError('note-exists', '同名笔记已存在，无法恢复')
      const current = sameId.length === 1 && sameDocument(record, sameId[0]) ? sameId[0] : null
      if (sameId.length > 0 && !current) throw new NoteFileError('note-exists', '笔记已存在，无法恢复')
      const path = join(dir, record.fileName)
      assertInside(dir, path)
      if (current) {
        const currentPath = join(dir, current.fileName)
        assertInside(dir, currentPath)
        const currentRaw = await readFile(currentPath, 'utf8')
        // 与 write 共用同一判定：待恢复归属未定前不暂存、不删除历史目录。
        if (historyWritable(current)) await history.writeHistory(dir, current, noteDocId(current), currentRaw, maxHistory)
        if (current.fileName !== record.fileName) {
          await rename(currentPath, path)
          metaCache.delete(currentPath)
        }
      }
      const raw = serializeNote({
        id: record.id, kind: record.kind, title: record.title, bookId: book.id,
        docId: noteDocId(current) ?? noteDocId(record), created: record.createdAt, updated: record.updatedAt,
      }, bodyOf(body))
      await atomicWrite(path, raw)
      metaCache.delete(path)
      return readUnlocked(book, record.id)
    })
  }

  return {
    list: book => locked(book, () => listUnlocked(book)),
    read: (book, id) => locked(book, () => readUnlocked(book, id)),
    create,
    write,
    remove,
    restore,
    listHistory: (book, noteId) => locked(book, () => history.listHistory(book, noteId)),
    readHistory: (book, noteId, historyId) => locked(book, () => history.readHistory(book, noteId, historyId)),
    restoreHistory: (book, noteId, historyId) => locked(book, () => history.restoreHistory(book, noteId, historyId)),
    removeHistory: (book, noteId, historyId) => locked(book, () => history.removeHistory(book, noteId, historyId)),
    clearHistory: (book, noteId) => locked(book, () => history.clearHistory(book, noteId)),
  }
}
