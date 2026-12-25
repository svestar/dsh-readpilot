import { mkdir, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { NoteBookRef } from '../../../../shared/contracts/notes.ts'
import { readJsonStrict, writeJson } from '../../../lib/fs-json.ts'
import {
  BOOK_ID_PATTERN, BOOK_META_FILE, HISTORY_DIR, NoteFileError, assertBookId, ensureNotesRootOwnership, exists,
  isNotFound, rejectLinkedDirectory, rejectLinkedNotesRoot, sanitizeTitle, slugify,
} from './paths.ts'

interface BookMeta {
  version: number
  bookId: string
  title: string
  sourcePath?: string
}

/** 归属文件缺失时的哨兵：与“解析成功但内容为 `null`”区分开，后者属于数据损坏。 */
const NO_META = Symbol('no-book-meta')

function isBookMeta(value: unknown): value is BookMeta {
  // bookId 必须是书库 id 的真实格式：空串或非法字符同样视为归属损坏，不能当成归属其他书。
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    && typeof (value as { bookId?: unknown }).bookId === 'string'
    && BOOK_ID_PATTERN.test((value as { bookId: string }).bookId)
}

async function readBookMeta(dir: string): Promise<BookMeta | null> {
  // 损坏的归属文件要保持原样：调用方拿到错误后按目录隔离，不能当成“无归属”。
  // 结构不符（bookId 缺失或格式非法、是数组或 null）与 JSON 解析失败同一路径处理。
  const value = await readJsonStrict<unknown>(join(dir, BOOK_META_FILE), NO_META)
  if (value === NO_META) return null
  if (!isBookMeta(value)) throw new NoteFileError('data-corrupt', '笔记目录归属文件缺少有效的 bookId')
  return value
}

/** 目录名是否符合 `ensureBookDir` 的命名约定 `${slug}-${bookId 前 8 位}`（重名时追加 `-序号`）。 */
function nameMayOwn(dirName: string, bookId: string): boolean {
  const suffix = `-${bookId.slice(0, 8)}`
  const matched = (name: string): boolean => name.length > suffix.length && name.endsWith(suffix)
  return matched(dirName) || matched(dirName.replace(/-\d+$/, ''))
}

export interface BookDirLookup {
  dir: string | null
  /** 存在可能属于该书的损坏候选目录（归属文件损坏或缺失）：调用方不能当成“没有目录”而新建第二个目录。 */
  uncertain: boolean
  /** 存在无法归属到该书的损坏目录：该书可能仍没有目录，但全局数据不完整。 */
  damaged: boolean
}

export async function findBookDir(root: string, bookId: string): Promise<BookDirLookup> {
  let entries
  try {
    await rejectLinkedNotesRoot(root)
    entries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error instanceof NoteFileError) throw error
    return { dir: null, uncertain: !isNotFound(error), damaged: false }
  }
  let dir: string | null = null
  let uncertain = false
  let damaged = false
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    let meta: BookMeta | null
    try {
      meta = await readBookMeta(join(root, entry.name))
    } catch {
      // 单本归属文件损坏只隔离该目录：保留文件、跳过匹配。
      // 名字符合命名约定才视为可能属于该书（阻塞其写入），否则记为无法归属的损坏目录。
      if (nameMayOwn(entry.name, bookId)) uncertain = true
      else damaged = true
      continue
    }
    if (meta === null) {
      // 缺归属文件：只有目录名符合该书命名约定时才按归属不明处理，普通用户目录保持忽略。
      if (nameMayOwn(entry.name, bookId)) uncertain = true
      continue
    }
    // 不提前返回：损坏目录的统计不能取决于目录遍历顺序。
    if (dir === null && meta.bookId === bookId) {
      const bookDir = join(root, entry.name)
      await rejectLinkedDirectory(join(bookDir, HISTORY_DIR), '笔记历史目录是符号链接或联接，不能继续操作')
      dir = bookDir
    }
  }
  // 已找到目标目录时，同名可疑目录只让完整性降级，不再阻塞创建。
  return { dir, uncertain: dir === null && uncertain, damaged: damaged || (dir !== null && uncertain) }
}

/** 目标书目录；存在可能属于该书的损坏候选时按该书报 data-corrupt，调用方不得另建目录。 */
export async function requireBookDir(root: string, bookId: string): Promise<string | null> {
  const found = await findBookDir(root, bookId)
  if (!found.dir && found.uncertain) {
    throw new NoteFileError('data-corrupt', '笔记目录归属文件损坏或不可读，无法确认笔记目录')
  }
  return found.dir
}

export async function ensureBookDir(root: string, book: NoteBookRef): Promise<string> {
  const bookId = assertBookId(book.id)
  await ensureNotesRootOwnership(root)
  const existing = await requireBookDir(root, bookId)
  if (existing) return existing
  const title = sanitizeTitle(book.title, '书籍')
  const base = `${slugify(title)}-${bookId.slice(0, 8)}`
  let dir = join(root, base)
  let index = 2
  while (await exists(dir)) {
    dir = join(root, `${base}-${index}`)
    index += 1
  }
  await mkdir(dir, { recursive: true })
  await writeJson(join(dir, BOOK_META_FILE), {
    version: 1,
    bookId,
    title,
    ...(book.path ? { sourcePath: book.path } : {}),
  })
  return dir
}
