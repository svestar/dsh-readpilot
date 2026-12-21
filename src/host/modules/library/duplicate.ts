import { lstat, realpath, rm, stat } from 'node:fs/promises'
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
import { contentKeyFor, type Book } from './book.ts'
import {
  deleteLibraryRecord,
  loadLibraryIndex,
  saveLibraryIndex,
  type LibraryIndex,
  type LibraryRecord,
} from './index-store.ts'
import { isWithin } from './probe.ts'

/** 长笔记探测结果：`certain=false`（目录/条目不可读或归属不明）一律按“有数据”处理。 */
export interface NoteFileProbe {
  records: NoteFileRecord[]
  certain: boolean
}

export interface DuplicateDependencies {
  dataDir: string
  books(options?: { fresh?: boolean }): Promise<Book[]>
  currentSettings(): Promise<Settings>
  notes(bookId: string): Promise<unknown[]>
  noteFiles(book: { id: string; title: string; path?: string }): Promise<NoteFileProbe>
  progress(): Promise<ProgressMap>
  sessions(): Promise<SessionMap>
  /** 严格读取会话映射：损坏时抛错，供数据探测按“有数据”处理，而不是沿用快照的降级空对象。 */
  sessionsStrict?(): Promise<SessionMap>
  meta(): Promise<LibraryMeta>
  /** Remove derived artifacts (semantic index) for a book id that disappears. */
  removeBookArtifacts?(bookId: string): Promise<void>
  /** 按书存储、不随书库索引迁移的额外用户数据（记忆卡、角色卡、草稿、伴读设置）。 */
  bookHasExtraData?(bookId: string): Promise<boolean>
  invalidate(): void
  state(): Promise<ReaderState>
}

export function createDuplicateService(deps: DuplicateDependencies) {
  /** 读取失败按“有数据”处理：宁可拒绝删除，也不让无法核对的用户数据失去归属。 */
  async function readSafely(read: () => Promise<boolean>): Promise<boolean> {
    try {
      return await read()
    } catch {
      return true
    }
  }

  function hasLongNotes(book: BookSummary): Promise<boolean> {
    return readSafely(async () => {
      const probe = await deps.noteFiles(book)
      return !probe.certain || probe.records.length > 0
    })
  }

  function hasSessionBinding(bookId: string): Promise<boolean> {
    return readSafely(async () => Boolean((await (deps.sessionsStrict ?? deps.sessions)())[bookId]))
  }

  async function bookHasUserData(book: BookSummary): Promise<boolean> {
    const [notes, progress, sessions, meta, longNotes, extra] = await Promise.all([
      deps.notes(book.id),
      deps.progress(),
      hasSessionBinding(book.id),
      deps.meta(),
      hasLongNotes(book),
      deps.bookHasExtraData ? deps.bookHasExtraData(book.id) : false,
    ])
    const hasMeta = Boolean(meta.tags[book.id] || meta.status[book.id] || meta.rating[book.id])
    return notes.length > 0 || Boolean(progress[book.id]) || sessions || hasMeta || longNotes || extra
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

  /** 当前书库根的真实路径；未配置书库时抛 no-library。 */
  async function libraryRoot(): Promise<string> {
    const settings = await deps.currentSettings()
    if (!settings.libraryDir) throw new ReaderError('no-library', '还没有配置书库')
    return realpath(settings.libraryDir)
  }

  /**
   * 删除前在写队列内重新核对两侧内容身份：扫描缓存可能落后于磁盘，
   * 因此拒绝符号链接、拒绝解析到同一物理文件的两侧，并要求两侧现在的内容键都与各自索引记录一致。
   * 任一项不满足即中止，不删除任何文件。
   */
  async function verifyDuplicatePair(book: Book, kept: Book): Promise<void> {
    const infos = await Promise.all([lstat(book.path), lstat(kept.path)]).catch(() => {
      throw new ReaderError('not-duplicate', '删除前无法确认两侧文件，未删除任何文件')
    })
    const [bookInfo, keptInfo] = infos
    if (bookInfo.isSymbolicLink() || keptInfo.isSymbolicLink()) {
      throw new ReaderError('not-duplicate', '两侧文件存在符号链接，未删除任何文件')
    }
    const [bookReal, keptReal] = await Promise.all([realpath(book.path), realpath(kept.path)])
    if (bookReal === keptReal) {
      throw new ReaderError('not-duplicate', '两侧指向同一物理文件，未删除任何文件')
    }
    const [bookKey, keptKey] = await Promise.all([
      contentKeyFor(book.path, bookInfo.size, book.format).catch(() => null),
      contentKeyFor(kept.path, keptInfo.size, kept.format).catch(() => null),
    ])
    if (keptKey === null) throw new ReaderError('not-duplicate', '删除前无法读取保留侧内容，未删除任何文件')
    if (bookKey === null) throw new ReaderError('not-duplicate', '删除前无法读取被删侧内容，未删除任何文件')
    if (keptKey !== kept.contentKey) {
      throw new ReaderError('not-duplicate', '保留侧内容已被外部改写，未删除任何文件')
    }
    if (bookKey !== book.contentKey) {
      throw new ReaderError('not-duplicate', '被删侧内容已被外部改写，请重新扫描后确认，未删除任何文件')
    }
  }

  async function bookFileTarget(book: Book): Promise<string> {
    const root = await libraryRoot()
    const target = await realpath(book.path)
    if (!isWithin(root, target)) {
      throw new ReaderError('invalid-path', '只能删除书库目录内的书籍文件')
    }
    return target
  }

  /**
   * 同内容、位于当前书库根、且文件仍在磁盘上的副本。
   * 以索引最新记录为准：扫描缓存可能仍列出已被外部删除的文件，那些记录既不能删除也不能算作另一份副本。
   */
  async function duplicateGroup(index: LibraryIndex, record: LibraryRecord, root: string): Promise<Book[]> {
    const candidates = Object.values(index.records).filter(candidate =>
      !candidate.vanished
      && candidate.contentKey === record.contentKey
      && isWithin(root, candidate.path))
    const files: Book[] = []
    for (const candidate of candidates) {
      try {
        if (!(await stat(candidate.path)).isFile()) continue
      } catch {
        continue
      }
      files.push(bookOf(candidate))
    }
    return files.sort((left, right) => right.mtimeMs - left.mtimeMs || left.path.localeCompare(right.path))
  }

  return async function deleteDuplicate({ bookId }: { bookId?: unknown } = {}): Promise<ReaderState> {
    const books = await deps.books()
    const known = books.find(candidate => candidate.id === bookId)
    if (!known) throw new ReaderError('book-not-found', `书库中找不到书籍：${String(bookId)}`)

    // 整组删除（重读索引、校验用户数据、删文件、写索引）在同一队列内串行，
    // 避免并发删除主记录与副本时互相覆盖索引或留下指向已删文件的记录。
    await enqueueWrite(`library-index:${deps.dataDir}`, async () => {
      const index = await loadLibraryIndex(deps.dataDir)
      const record = index.records[known.id]
      if (!record || record.vanished) throw new ReaderError('book-not-found', `书库中找不到书籍：${String(bookId)}`)
      const group = await duplicateGroup(index, record, await libraryRoot())
      if (!group.some(candidate => candidate.id === record.bookId)) {
        throw new ReaderError('not-duplicate', '这本书的文件已不在书库中')
      }
      if (group.length < 2) throw new ReaderError('not-duplicate', '这本书没有同内容副本')
      const book = bookOf(record)

      if (book.duplicateOf) {
        if (await bookHasUserData(book)) {
          throw new ReaderError('duplicate-has-data', '副本已有批注、进度或笔记，不能直接删除；请保留两份')
        }
        const kept = group.find(candidate => candidate.id === book.duplicateOf)
          ?? group.find(candidate => candidate.id !== book.id)
        if (!kept) throw new ReaderError('not-duplicate', '没有可保留的副本')
        await verifyDuplicatePair(book, kept)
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
        await verifyDuplicatePair(book, replacement)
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
