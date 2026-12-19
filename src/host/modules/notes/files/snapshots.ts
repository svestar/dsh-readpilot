import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { NoteFileRecord } from '../../../../shared/contracts/notes.ts'
import {
  DOC_ID_PATTERN, HISTORY_DOC_FILE, HISTORY_ID_PATTERN, NOTE_ID_PATTERN, NoteFileError, isNotFound, parseFrontMatter, serializeNote,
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

// 有 docId 的一方只接受显式匹配的快照，防止旧代次或缺少代次的残留混入。
export function snapshotMatches(meta: Record<string, string>, note: NoteFileRecord, docId?: string): boolean {
  const identity = meta.id === note.id && meta.kind === note.kind && meta.bookId === note.bookId && Number(meta.created) === note.createdAt
  return identity && (!docId || meta.docId === docId)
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

// 新快照写入时补齐或纠正 docId，使绑定目录内的每份快照都有可校验身份。
export function snapshotContent(note: NoteFileRecord, docId: string | undefined, raw: string): string {
  if (!docId) return raw
  const parsed = parseFrontMatter(raw)
  if (parsed.meta.docId === docId) return raw
  const meta = parsed.meta
  const created = Number(meta.created)
  const updated = Number(meta.updated)
  return serializeNote({
    id: meta.id && NOTE_ID_PATTERN.test(meta.id) ? meta.id : note.id,
    kind: meta.kind === 'book' || meta.kind === 'topic' ? meta.kind : note.kind,
    title: meta.title || note.title,
    bookId: meta.bookId || note.bookId,
    docId,
    created: Number.isFinite(created) && created > 0 ? created : note.createdAt,
    updated: Number.isFinite(updated) && updated > 0 ? updated : note.updatedAt,
  }, parsed.body)
}
