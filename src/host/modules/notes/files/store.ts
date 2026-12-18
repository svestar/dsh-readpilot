import { randomBytes } from 'node:crypto'
import { readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { NoteBookRef, NoteFileContent, NoteFileKind, NoteFileRecord, NoteHistoryEntry } from '../../../../shared/contracts/notes.ts'
import { enqueueWrite } from '../../../lib/write-queue.ts'
import { bindHistoryDoc, createNoteHistory, historyDirOf, pruneOrphanHistories, removeHistoryForNote, type RemoveHistoryDir } from './history.ts'
import {
  BOOK_NOTE_FILE, MAX_HISTORY, META_CACHE_LIMIT, NoteFileError, assertBookId, assertInside, atomicWrite,
  bodyOf, createDocId, ensureBookDir, exists, findBookDir, hashOf, isNotFound, noteDocId, parseFrontMatter,
  recordOf, sameDocument, sanitizeTitle, serializeNote, setNoteDocId, slugify, uniqueFileName,
} from './paths.ts'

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
  const removeNoteFile = options.removeNoteFile ?? (path => rm(path, { force: true }))
  const metaCache = new Map<string, { mtimeMs: number; size: number; note: NoteFileRecord }>()

  // 外部编辑器可能剥离 front-matter 的 docId；校验历史绑定属于当前笔记后沿用该代次。绑定不可读时不缓存。
  async function resolveRecord(dir: string, fileName: string, book: NoteBookRef): Promise<{ note: NoteFileRecord; body: string; resolved: boolean } | null> {
    const parsed = await recordOf(dir, fileName, book, readText)
    if (!parsed) return null
    if (noteDocId(parsed.note)) return { ...parsed, resolved: true }
    try {
      const bound = await bindHistoryDoc(historyDirOf(dir, parsed.note.id), parsed.note, readText)
      if (bound) setNoteDocId(parsed.note, bound)
      return { ...parsed, resolved: true }
    } catch (error) {
      if (!(error instanceof NoteFileError)) throw error
      return { ...parsed, resolved: false }
    }
  }

  async function noteRecordOf(dir: string, fileName: string, book: NoteBookRef): Promise<NoteFileRecord | null> {
    const path = join(dir, fileName)
    assertInside(dir, path)
    let info
    try {
      info = await stat(path)
    } catch (error) {
      if (!isNotFound(error)) throw error
      metaCache.delete(path)
      return null
    }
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

  async function list(book: NoteBookRef): Promise<NoteFileRecord[]> {
    assertBookId(book.id)
    const dir = await findBookDir(root, book.id)
    if (!dir) return []
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return []
    }
    const notes: NoteFileRecord[] = []
    let uncertain = false
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith('.') || !entry.name.endsWith('.md')) continue
      try {
        const note = await noteRecordOf(dir, entry.name, book)
        if (note) notes.push(note)
      } catch {
        uncertain = true
      }
    }
    if (!uncertain) await pruneOrphanHistories(dir, new Set(notes.map(note => note.id)))
    return notes.sort((left, right) => {
      if (left.kind !== right.kind) return left.kind === 'book' ? -1 : 1
      return right.updatedAt - left.updatedAt
    })
  }

  async function requireNote(book: NoteBookRef, id: string): Promise<{ dir: string; note: NoteFileRecord; docId?: string }> {
    assertBookId(book.id)
    const dir = await findBookDir(root, book.id)
    if (!dir) throw new NoteFileError('note-not-found', '笔记不存在')
    for (const note of await list(book)) {
      if (note.id === id) return { dir, note, docId: noteDocId(note) }
    }
    throw new NoteFileError('note-not-found', '笔记不存在')
  }

  async function read(book: NoteBookRef, id: string): Promise<NoteFileContent> {
    assertBookId(book.id)
    const dir = await findBookDir(root, book.id)
    if (!dir) throw new NoteFileError('note-not-found', '笔记不存在')
    for (const note of await list(book)) {
      if (note.id !== id) continue
      const parsed = await resolveRecord(dir, note.fileName, book)
      if (!parsed) break
      return { note: parsed.note, body: parsed.body, hash: parsed.note.hash }
    }
    throw new NoteFileError('note-not-found', '笔记不存在')
  }

  function withBookLock<T>(bookId: string, task: () => Promise<T>): Promise<T> {
    return enqueueWrite(`${root}::${bookId}`, task)
  }
  async function create(book: NoteBookRef, input: { title?: unknown; kind?: unknown; body?: unknown }): Promise<NoteFileContent> {
    const bookId = assertBookId(book.id)
    return withBookLock(bookId, async () => {
      const kind: NoteFileKind = input.kind === 'book' ? 'book' : 'topic'
      const title = sanitizeTitle(input.title, kind === 'book' ? '整书笔记' : '未命名')
      const dir = await ensureBookDir(root, book)
      const fileName = kind === 'book' ? BOOK_NOTE_FILE : await uniqueFileName(dir, slugify(title))
      const path = join(dir, fileName)
      assertInside(dir, path)
      if (await exists(path)) {
        throw new NoteFileError('note-exists', kind === 'book' ? '整书笔记已存在' : '同名笔记已存在')
      }
      const id = kind === 'book' ? 'book' : `note-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
      const stamp = Date.now()
      const raw = serializeNote({
        id,
        kind,
        title,
        bookId,
        docId: createDocId(),
        created: stamp,
        updated: stamp,
      }, bodyOf(input.body ?? `# ${title}\n`))
      await atomicWrite(path, raw)
      metaCache.delete(path)
      return read(book, id)
    })
  }

  async function write(book: NoteBookRef, id: string, input: { title?: unknown; body?: unknown; baseHash?: unknown }): Promise<NoteFileContent> {
    assertBookId(book.id)
    return withBookLock(book.id, async () => {
      const dir = await findBookDir(root, book.id)
      if (!dir) throw new NoteFileError('note-not-found', '笔记不存在')
      const current = (await list(book)).find(note => note.id === id) ?? null
      if (!current) throw new NoteFileError('note-not-found', '笔记不存在')
      const path = join(dir, current.fileName)
      assertInside(dir, path)
      const raw = await readFile(path, 'utf8')
      const currentHash = hashOf(raw)
      if (typeof input.baseHash === 'string' && input.baseHash && input.baseHash !== currentHash) {
        throw new NoteFileError('note-conflict', '笔记已被其他编辑修改')
      }
      const parsed = parseFrontMatter(raw)
      const title = sanitizeTitle(input.title ?? parsed.meta.title, current.title)
      const kind: NoteFileKind = current.kind
      let fileName = current.fileName
      if (kind !== 'book' && slugify(title) !== slugify(current.title)) {
        fileName = await uniqueFileName(dir, slugify(title), current.fileName)
      }
      const stamp = Date.now()
      const content = serializeNote({
        id: current.id,
        kind,
        title,
        bookId: book.id,
        docId: noteDocId(current),
        created: current.createdAt,
        updated: stamp,
      }, bodyOf(input.body ?? parsed.body))
      await history.writeHistory(dir, current, noteDocId(current), raw, maxHistory)
      if (fileName !== current.fileName) {
        const next = join(dir, fileName)
        assertInside(dir, next)
        await rename(path, next)
        metaCache.delete(path)
      }
      const target = join(dir, fileName)
      await atomicWrite(target, content)
      metaCache.delete(target)
      return read(book, current.id)
    })
  }

  async function remove(book: NoteBookRef, id: string): Promise<boolean> {
    assertBookId(book.id)
    return withBookLock(book.id, async () => {
      const dir = await findBookDir(root, book.id)
      if (!dir) return false
      const note = (await list(book)).find(item => item.id === id)
      if (!note) return false
      const path = join(dir, note.fileName)
      assertInside(dir, path)
      const historyDir = historyDirOf(dir, note.id)
      const tag = randomBytes(4).toString('hex')
      const noteTemp = join(dir, `.removing-${tag}.tmp`)
      const historyTemp = `${historyDir}.removing-${tag}`
      const raw = await readText(path).catch(() => { throw new NoteFileError('invalid-note', '笔记删除失败') })
      await rename(path, noteTemp).catch(() => { throw new NoteFileError('invalid-note', '笔记删除失败') })
      let historyMoved = false
      let noteRemoved = false
      try {
        historyMoved = await rename(historyDir, historyTemp).then(() => true, error => {
          if (isNotFound(error)) return false
          throw new NoteFileError('invalid-note', '笔记历史清理失败')
        })
        await removeNoteFile(noteTemp).catch(() => { throw new NoteFileError('invalid-note', '笔记删除失败') })
        noteRemoved = true
        if (historyMoved) await removeHistoryForNote(historyTemp, options.removeHistoryDir)
      } catch (error) {
        if (noteRemoved) await atomicWrite(path, raw).catch(() => {})
        else await rename(noteTemp, path).catch(() => {})
        if (historyMoved) await rename(historyTemp, historyDir).catch(() => {})
        throw error
      }
      metaCache.delete(path)
      return true
    })
  }
  const history = createNoteHistory({ maxHistory, requireNote, readContent: read, readText, renameFile: options.renameFile })

  async function restore(book: NoteBookRef, record: NoteFileRecord, body: string): Promise<NoteFileContent> {
    const bookId = assertBookId(book.id)
    return withBookLock(bookId, async () => {
      const dir = await ensureBookDir(root, book)
      const notes = await list(book)
      const sameId = notes.filter(note => note.id === record.id)
      const sameFile = notes.find(note => note.fileName === record.fileName) ?? null
      if (sameFile && sameFile.id !== record.id) {
        throw new NoteFileError('note-exists', '同名笔记已存在，无法恢复')
      }
      const current = sameId.length === 1 && sameDocument(record, sameId[0]) ? sameId[0] : null
      if (sameId.length > 0 && !current) {
        throw new NoteFileError('note-exists', '笔记已存在，无法恢复')
      }
      const path = join(dir, record.fileName)
      assertInside(dir, path)
      if (current) {
        const currentPath = join(dir, current.fileName)
        assertInside(dir, currentPath)
        const currentRaw = await readFile(currentPath, 'utf8')
        await history.writeHistory(dir, current, noteDocId(current), currentRaw, maxHistory)
        if (current.fileName !== record.fileName) {
          await rename(currentPath, path)
          metaCache.delete(currentPath)
        }
      }
      const raw = serializeNote({
        id: record.id,
        kind: record.kind,
        title: record.title,
        bookId,
        docId: noteDocId(current) ?? noteDocId(record),
        created: record.createdAt,
        updated: record.updatedAt,
      }, bodyOf(body))
      await atomicWrite(path, raw)
      metaCache.delete(path)
      return read(book, record.id)
    })
  }

  return {
    list,
    read,
    create,
    write,
    remove,
    restore,
    listHistory: history.listHistory,
    readHistory: history.readHistory,
    restoreHistory: (book, noteId, historyId) =>
      withBookLock(assertBookId(book.id), () => history.restoreHistory(book, noteId, historyId)),
    removeHistory: history.removeHistory,
    clearHistory: history.clearHistory,
  }
}
