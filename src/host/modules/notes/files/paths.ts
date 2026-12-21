import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import type {
  NoteBookRef,
  NoteFileRecord,
} from '../../../../shared/contracts/notes.ts'
import { NOTES_MARKER } from '../../../lib/notes-paths.ts'
import { readJsonStrict, writeJson } from '../../../lib/fs-json.ts'
import { PluginError } from '../../../lib/errors.ts'

export const NOTES_DIR_NAME = 'notes'
export const BOOK_NOTE_FILE = 'book.md'
export const BOOK_META_FILE = '.book.json'
export const HISTORY_DIR = '.history'
export const HISTORY_DOC_FILE = '.doc'
export const HISTORY_COMMITTED_FILE = '.committed'
export const BOOK_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
export const NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
export const DOC_ID_PATTERN = /^[0-9a-f]{16}$/
export const HISTORY_ID_PATTERN = /^\d{10,16}-[0-9a-f]{6,32}\.md$/
export const MAX_TITLE = 80
export const MAX_BODY = 200_000
export const MAX_HISTORY = 10
export const META_CACHE_LIMIT = 256
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

export class NoteFileError extends PluginError {
  constructor(code: string, message: string, options?: ErrorOptions) {
    super(code, message, false, options)
    this.name = 'NoteFileError'
  }
}

interface BookMeta {
  version: number
  bookId: string
  title: string
  sourcePath?: string
}

interface ParsedNote {
  meta: Record<string, string>
  body: string
}

export function hashOf(value: string): string {
  return createHash('sha1').update(value).digest('hex')
}

const DOC_IDS = new WeakMap<NoteFileRecord, string>()

export function createDocId(): string {
  return randomBytes(8).toString('hex')
}

/** 文档代次只存在于内存与 front-matter，不暴露到 RPC 字段。 */
export function noteDocId(note: NoteFileRecord | null): string | undefined {
  return note ? DOC_IDS.get(note) : undefined
}

/** 从历史绑定反向恢复文档代次，同样不暴露到 RPC 字段。 */
export function setNoteDocId(note: NoteFileRecord, docId: string): void {
  DOC_IDS.set(note, docId)
}

/** 同 id 同毫秒重建的整书笔记也不算同一文档。 */
export function sameDocument(record: NoteFileRecord, current: NoteFileRecord): boolean {
  if (record.id !== current.id || record.kind !== current.kind || record.createdAt !== current.createdAt) return false
  const oldDoc = DOC_IDS.get(record)
  const currentDoc = DOC_IDS.get(current)
  if (oldDoc || currentDoc) return oldDoc === currentDoc
  return true
}

export function assertBookId(bookId: unknown): string {
  if (typeof bookId !== 'string' || !BOOK_ID_PATTERN.test(bookId)) {
    throw new NoteFileError('invalid-book', 'bookId 不合法')
  }
  return bookId
}

export function assertNoteId(noteId: unknown): string {
  if (typeof noteId !== 'string' || !NOTE_ID_PATTERN.test(noteId)) {
    throw new NoteFileError('invalid-note', '笔记 id 不合法')
  }
  return noteId
}

export function assertHistoryId(historyId: unknown): string {
  if (typeof historyId !== 'string' || !HISTORY_ID_PATTERN.test(historyId)) {
    throw new NoteFileError('invalid-history', '历史版本 id 不合法')
  }
  return historyId
}

function sanitizeTitle(value: unknown, fallback: string): string {
  const title = typeof value === 'string'
    ? value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_TITLE)
    : ''
  return title || fallback
}

export { sanitizeTitle }

function slugify(value: string): string {
  const slug = value
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.\- ]+|[.\- ]+$/g, '')
    .slice(0, 48)
  const safe = slug || 'note'
  const stem = safe.split('.')[0]
  return WINDOWS_RESERVED.test(stem) ? `note-${safe}` : safe
}

export { slugify }

export function bodyOf(value: unknown): string {
  if (typeof value !== 'string') return ''
  if (value.length > MAX_BODY) throw new NoteFileError('note-too-large', '笔记正文过长')
  return `${value.replace(/\r\n?/g, '\n').replace(/\s+$/g, '')}\n`
}

export function parseFrontMatter(raw: string): ParsedNote {
  const text = raw.replace(/^\uFEFF/, '')
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!match) return { meta: {}, body: text.replace(/^\n/, '') }
  const meta: Record<string, string> = {}
  for (const line of match[1].split(/\r?\n/)) {
    const entry = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line)
    if (!entry) continue
    let value = entry[2].trim()
    if (value.startsWith('"') && value.endsWith('"')) {
      try {
        value = String(JSON.parse(value))
      } catch {
        value = value.slice(1, -1)
      }
    } else if (value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1)
    }
    meta[entry[1]] = value
  }
  return { meta, body: text.slice(match[0].length).replace(/^\n/, '') }
}

export function serializeNote(meta: Record<string, string | number | undefined>, body: string): string {
  const lines = [
    '---',
    `id: ${meta.id}`,
    `kind: ${meta.kind}`,
    `title: ${JSON.stringify(String(meta.title))}`,
    `bookId: ${meta.bookId}`,
    ...(meta.docId ? [`docId: ${meta.docId}`] : []),
    `created: ${meta.created}`,
    `updated: ${meta.updated}`,
    '---',
    '',
    body,
  ]
  return lines.join('\n')
}

export async function atomicWrite(path: string, content: string, renameFile: (from: string, to: string) => Promise<void> = rename): Promise<void> {
  const temporary = `${path}.${process.pid}.${randomBytes(3).toString('hex')}.partial`
  try {
    await writeFile(temporary, content, 'utf8')
    await renameFile(temporary, path)
  } finally {
    await unlink(temporary).catch(() => {})
  }
}

export async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true, () => false)
}

export const isNotFound = (error: unknown): boolean => (error as NodeJS.ErrnoException | null)?.code === 'ENOENT'

/**
 * 标记会让书库扫描整目录排除 `notes/`，所以只有目录确由插件拥有时才写：
 * 目录原本不存在、为空，或只含插件自己的条目（标记、`.history`、带 `.book.json` 的子目录）。
 * 发现用户内容时拒绝接管，避免把用户的 `notes/` 书藏起来。
 * 备份恢复等其他写入方必须复用这里的判定，不得另立规则。
 */
export async function ensureNotesRootOwnership(root: string): Promise<void> {
  const created = !await exists(root)
  await mkdir(root, { recursive: true })
  const marker = join(root, NOTES_MARKER)
  if (await exists(marker)) return
  if (!created) {
    for (const entry of await readdir(root, { withFileTypes: true })) {
      const owned = entry.name === NOTES_MARKER
        || (entry.isDirectory() && (entry.name === HISTORY_DIR || await exists(join(root, entry.name, BOOK_META_FILE))))
      if (!owned) throw new NoteFileError('notes-dir-conflict', 'notes 目录已有用户内容，不能自动接管')
    }
  }
  try {
    await writeFile(marker, 'dsh-readpilot notes\n', { encoding: 'utf8', flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== 'EEXIST') throw error
  }
}

async function readBookMeta(dir: string): Promise<BookMeta | null> {
  // 损坏的归属文件要保持原样：调用方拿到错误后按目录隔离，不能当成“无归属”。
  const value = await readJsonStrict<BookMeta | null>(join(dir, BOOK_META_FILE), null)
  return value && typeof value.bookId === 'string' ? value : null
}

export interface BookDirLookup {
  dir: string | null
  /** 存在无法读取归属文件的候选目录：调用方不能当成“没有目录”而新建第二个目录。 */
  uncertain: boolean
}

export async function findBookDir(root: string, bookId: string): Promise<BookDirLookup> {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    return { dir: null, uncertain: !isNotFound(error) }
  }
  let uncertain = false
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const dir = join(root, entry.name)
    let meta: BookMeta | null
    try {
      meta = await readBookMeta(dir)
    } catch {
      // 单本归属文件损坏只隔离该目录：保留文件、跳过匹配，但记下“归属不明”供调用方保守处理。
      uncertain = true
      continue
    }
    if (meta?.bookId === bookId) return { dir, uncertain: false }
  }
  return { dir: null, uncertain }
}

/** 目标书目录；目录不存在但存在归属不明的候选时按该书报 data-corrupt，调用方不得另建目录。 */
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

export async function uniqueFileName(dir: string, slug: string, ignore?: string): Promise<string> {
  let name = `${slug}.md`
  let index = 2
  while (name !== ignore && await exists(join(dir, name))) {
    name = `${slug}-${index}.md`
    index += 1
  }
  return name
}

export function assertInside(dir: string, path: string): void {
  const base = resolve(dir)
  const target = resolve(path)
  if (target !== base && !target.startsWith(`${base}${sep}`)) {
    throw new NoteFileError('invalid-note', '笔记路径越界')
  }
}
