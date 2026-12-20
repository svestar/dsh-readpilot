import { readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { NoteBookRef, NoteFileKind, NoteFileRecord } from '../../../../shared/contracts/notes.ts'
import {
  BOOK_NOTE_FILE, DOC_ID_PATTERN, NOTE_ID_PATTERN, assertInside, hashOf, isNotFound,
  parseFrontMatter, sanitizeTitle, setNoteDocId,
} from './paths.ts'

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
  if (parsed.meta.docId && DOC_ID_PATTERN.test(parsed.meta.docId)) setNoteDocId(note, parsed.meta.docId)
  return { note, body: parsed.body }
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
