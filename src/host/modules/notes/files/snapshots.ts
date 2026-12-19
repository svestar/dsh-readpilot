import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { NoteFileRecord } from '../../../../shared/contracts/notes.ts'
import {
  DOC_ID_PATTERN, HISTORY_DOC_FILE, HISTORY_ID_PATTERN, NoteFileError, isNotFound, parseFrontMatter, serializeNote,
} from './paths.ts'

export type ReadText = (path: string) => Promise<string>
export type RenameFile = (from: string, to: string) => Promise<void>
export const defaultReadText: ReadText = path => readFile(path, 'utf8')

export function historyStamp(id: string, mtime: number): number {
  const stamp = Number(/^(\d+)-/.exec(id)?.[1] ?? NaN)
  return Number.isFinite(stamp) && stamp > 0 ? stamp : mtime
}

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

export function snapshotIdentityMatches(meta: Record<string, string>, note: NoteFileRecord): boolean {
  return meta.id === note.id && meta.kind === note.kind && meta.bookId === note.bookId && Number(meta.created) === note.createdAt
}

// 有 docId 的一方只接受显式匹配的快照，防止旧代次或缺少代次的残留混入。
export function snapshotMatches(meta: Record<string, string>, note: NoteFileRecord, docId?: string): boolean {
  return snapshotIdentityMatches(meta, note) && (!docId || meta.docId === docId)
}

export async function loadSnapshot(path: string, readText: ReadText) {
  try {
    const raw = await readText(path)
    return { raw, info: await stat(path) }
  } catch (error) {
    if (isNotFound(error)) return null
    throw new NoteFileError('invalid-note', '笔记历史不可读', { cause: error })
  }
}

export async function readSnapshots(historyDir: string, readText: ReadText): Promise<Record<string, string>[]> {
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

export async function legacyMatchesNote(historyDir: string, note: NoteFileRecord, readText: ReadText): Promise<boolean> {
  const metas = await readSnapshots(historyDir, readText)
  return metas.length > 0 && metas.every(meta => snapshotMatches(meta, note))
}

/** 只替换或补齐一个 front-matter 行，保留未知字段、顺序、引号、注释与正文；无 front-matter 返回 null。 */
export function setFrontMatterField(raw: string, key: string, value: string): string | null {
  const match = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$))/.exec(raw)
  if (!match) return null
  const [, head, front, tail] = match
  const separator = front.includes('\r\n') ? '\r\n' : '\n'
  const lines = front.split(/\r?\n/)
  const pattern = new RegExp(`^([ \\t]*${key}[ \\t]*:[ \\t]*)(.*)$`)
  let replaced = false
  for (let index = 0; index < lines.length; index += 1) {
    const found = pattern.exec(lines[index])
    if (!found) continue
    lines[index] = `${found[1]}${value}`
    replaced = true
  }
  if (!replaced) lines.push(`${key}: ${value}`)
  return `${head}${lines.join(separator)}${tail}${raw.slice(match[0].length)}`
}

// 新快照写入时补齐或纠正 docId；已有 front-matter 只改 docId 行，不重写其他字段与格式。
export function snapshotContent(note: NoteFileRecord, docId: string | undefined, raw: string): string {
  if (!docId) return raw
  const parsed = parseFrontMatter(raw)
  if (parsed.meta.docId === docId) return raw
  const updated = setFrontMatterField(raw, 'docId', docId)
  if (updated !== null) return updated
  const meta = parsed.meta
  const created = Number(meta.created)
  const updatedAt = Number(meta.updated)
  return serializeNote({
    id: meta.id ?? note.id,
    kind: meta.kind === 'book' || meta.kind === 'topic' ? meta.kind : note.kind,
    title: meta.title || note.title,
    bookId: meta.bookId || note.bookId,
    docId,
    created: Number.isFinite(created) && created > 0 ? created : note.createdAt,
    updated: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : note.updatedAt,
  }, parsed.body)
}
