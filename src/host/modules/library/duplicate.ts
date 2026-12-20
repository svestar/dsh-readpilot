import { realpath, rm } from 'node:fs/promises'
import { isAbsolute, relative } from 'node:path'
import { isSupportedFormat } from '../../../shared/book-format.ts'
import type { BookSummary } from '../../../shared/contracts/reading.ts'
import type { NoteFileRecord } from '../../../shared/contracts/notes.ts'
import type {
  LibraryMeta,
  ProgressMap,
  ReaderState,
  Settings,
} from '../../../shared/contracts/library.ts'
import type { SessionMap } from '../../../shared/contracts/companion.ts'
import { cachePath } from '../../lib/data-paths.ts'
import { ReaderError } from '../../lib/errors.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import type { Book } from './book.ts'
import { deleteLibraryRecord, loadLibraryIndex, saveLibraryIndex, type LibraryRecord } from './index-store.ts'

export interface DuplicateDependencies {
  dataDir: string
  books(options?: { fresh?: boolean }): Promise<Book[]>
  currentSettings(): Promise<Settings>
  notes(bookId: string): Promise<unknown[]>
  noteFiles(book: { id: string; title: string; path?: string }): Promise<NoteFileRecord[]>
  progress(): Promise<ProgressMap>
  sessions(): Promise<SessionMap>
  meta(): Promise<LibraryMeta>
  /** Remove derived artifacts (semantic index) for a book id that disappears. */
  removeBookArtifacts?(bookId: string): Promise<void>
  invalidate(): void
  state(): Promise<ReaderState>
}

export function createDuplicateService(deps: DuplicateDependencies) {
  async function bookHasUserData(book: BookSummary): Promise<boolean> {
    const [notes, progress, sessions, meta] = await Promise.all([
      deps.notes(book.id),
      deps.progress(),
      deps.sessions(),
      deps.meta(),
    ])
    const hasMeta = Boolean(meta.tags[book.id] || meta.status[book.id] || meta.rating[book.id])
    let hasLongNotes = false
    try {
      hasLongNotes = (await deps.noteFiles(book)).length > 0
    } catch {
      // A broken note store must not block duplicate handling.
    }
    return notes.length > 0 || Boolean(progress[book.id]) || Boolean(sessions[book.id]) || hasMeta || hasLongNotes
  }

  function bookOf(record: LibraryRecord): Book {
    return {
      id: record.bookId,
      title: record.title,
      path: record.path,
      format: record.format,
      supported: isSupportedFormat(record.format),
      size: record.size,
      mtimeMs: record.mtimeMs,
      contentKey: record.contentKey,
      ...(record.duplicateOf ? { duplicateOf: record.duplicateOf } : {}),
    }
  }

  async function bookFileTarget(book: Book): Promise<string> {
    const settings = await deps.currentSettings()
    if (!settings.libraryDir) throw new ReaderError('no-library', '还没有配置书库')
    const root = await realpath(settings.libraryDir)
    const target = await realpath(book.path)
    const rel = relative(root, target)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      throw new ReaderError('invalid-path', '只能删除书库目录内的书籍文件')
    }
    return target
  }

  return async function deleteDuplicate({ bookId }: { bookId?: unknown } = {}): Promise<ReaderState> {
    const books = await deps.books()
    const known = books.find(candidate => candidate.id === bookId)
    if (!known) throw new ReaderError('book-not-found', `书库中找不到书籍：${String(bookId)}`)
    const currentIds = new Set(books.map(candidate => candidate.id))

    // 整组删除（重读索引、校验用户数据、删文件、写索引）在同一队列内串行，
    // 避免并发删除主记录与副本时互相覆盖索引或留下指向已删文件的记录。
    await enqueueWrite(`library-index:${deps.dataDir}`, async () => {
      const index = await loadLibraryIndex(deps.dataDir)
      const record = index.records[known.id]
      if (!record) throw new ReaderError('book-not-found', `书库中找不到书籍：${String(bookId)}`)
      const book = bookOf(record)
      const group = Object.values(index.records)
        .filter(candidate => currentIds.has(candidate.bookId) && candidate.contentKey === record.contentKey)
        .map(bookOf)
        .sort((left, right) => right.mtimeMs - left.mtimeMs || left.path.localeCompare(right.path))
      if (group.length < 2) throw new ReaderError('not-duplicate', '这本书没有同内容副本')

      if (book.duplicateOf) {
        if (await bookHasUserData(book)) {
          throw new ReaderError('duplicate-has-data', '副本已有批注、进度或笔记，不能直接删除；请保留两份')
        }
        await rm(await bookFileTarget(book))
        deps.invalidate()
        deleteLibraryRecord(index, book.id)
        await saveLibraryIndex(deps.dataDir, index)
        await rm(cachePath(deps.dataDir, book.id), { force: true }).catch(() => undefined)
        await deps.removeBookArtifacts?.(book.id)
      } else {
        const replacement = group.find(candidate => candidate.id !== book.id)
        if (!replacement) throw new ReaderError('not-duplicate', '没有可提升的副本')
        const bookHasData = await bookHasUserData(book)
        const replacementHasData = await bookHasUserData(replacement)
        if (replacementHasData && bookHasData) {
          throw new ReaderError('duplicate-has-data', '主记录与剩余副本都有批注、进度或笔记，不能删除任一侧；请保留两份')
        }
        await rm(await bookFileTarget(book))
        deps.invalidate()
        if (replacementHasData) {
          // 用户数据在副本上：删主记录并释放副本关系，保留带数据的副本（id 与数据都不动）。
          deleteLibraryRecord(index, book.id)
          delete index.records[replacement.id].duplicateOf
          await saveLibraryIndex(deps.dataDir, index)
          await rm(cachePath(deps.dataDir, book.id), { force: true }).catch(() => undefined)
          await deps.removeBookArtifacts?.(book.id)
          return
        }
        record.path = replacement.path
        record.title = replacement.title
        record.size = replacement.size
        record.mtimeMs = replacement.mtimeMs
        record.duplicateOf = undefined
        deleteLibraryRecord(index, replacement.id)
        await saveLibraryIndex(deps.dataDir, index)
        await deps.removeBookArtifacts?.(replacement.id)
      }
    })

    return deps.state()
  }
}
