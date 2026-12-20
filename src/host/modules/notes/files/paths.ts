import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'
import type {
  NoteBookRef,
  NoteFileKind,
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

function parseNote(raw: string, fileName: string, book: NoteBookRef, mtime: number, path: string): { note: NoteFileRecord; body: string } {
  const parsed = parseFrontMatter(raw)
  const kind: NoteFileKind = fileName === BOOK_NOTE_FILE || parsed.meta.kind === 'book' ? 'book' : 'topic'
  const rawId = parsed.meta.id
  const id = rawId && NOTE_ID_PATTERN.test(rawId)
    ? rawId
    : (kind === 'book' ? 'book' : `file-${hashOf(`${book.id}/${fileName}`).slice(0, 12)}`)
  const created = Number(parsed.meta.created)
  const updated = Number(parsed.meta.updated)
  const note: NoteFileRecord = {
    id,
    kind,
    title: sanitizeTitle(parsed.meta.title, kind === 'book' ? '整书笔记' : basename(fileName, '.md')),
    bookId: book.id,
    fileName,
    path,
    size: Buffer.byteLength(raw, 'utf8'),
    hash: hashOf(raw),
    createdAt: Number.isFinite(created) && created > 0 ? created : mtime,
    updatedAt: Number.isFinite(updated) && updated > 0 ? updated : mtime,
  }
  if (parsed.meta.docId && DOC_ID_PATTERN.test(parsed.meta.docId)) DOC_IDS.set(note, parsed.meta.docId)
  return { note, body: parsed.body }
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

async function ensureRoot(root: string): Promise<void> {
  await mkdir(root, { recursive: true })
  const marker = join(root, NOTES_MARKER)
  if (await exists(marker)) return
  try {
    await writeFile(marker, 'dsh-readpilot notes\n', { encoding: 'utf8', flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== 'EEXIST') throw error
  }
}

async function readBookMeta(dir: string): Promise<BookMeta | null> {
  // 损坏的归属文件不能让目录被当成“无归属”：调用方拿到错误，原文件保持不变。
  const value = await readJsonStrict<BookMeta | null>(join(dir, BOOK_META_FILE), null)
  return value && typeof value.bookId === 'string' ? value : null
}

export async function findBookDir(root: string, bookId: string): Promise<string | null> {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return null
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const dir = join(root, entry.name)
    const meta = await readBookMeta(dir)
    if (meta?.bookId === bookId) return dir
  }
  return null
}

export async function ensureBookDir(root: string, book: NoteBookRef): Promise<string> {
  const bookId = assertBookId(book.id)
  await ensureRoot(root)
  const existing = await findBookDir(root, bookId)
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

export async function recordOf(dir: string, fileName: string, book: NoteBookRef, readText: (path: string) => Promise<string> = path => readFile(path, 'utf8')): Promise<{ note: NoteFileRecord; body: string } | null> {
  const path = join(dir, fileName)
  assertInside(dir, path)
  let raw: string
  let info
  try {
    raw = await readText(path)
    info = await stat(path)
  } catch (error) {
    if (isNotFound(error)) return null
    throw error
  }
  return parseNote(raw, fileName, book, info.mtimeMs, `notes/${basename(dir)}/${fileName}`)
}
