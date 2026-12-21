import { readdir } from 'node:fs/promises'
import type { NoteBookRef, NoteFileRecord } from '../../../../shared/contracts/notes.ts'
import { reclaimHistoryGarbage } from './gc.ts'
import { NoteFileError, isNotFound, requireBookDir } from './paths.ts'
import { recoverHiddenNotes, type RecoveryDeps } from './recovery.ts'

export interface NoteListProbe {
  records: NoteFileRecord[]
  /** false 表示存在无法读取或归属不明的目录/条目：破坏性操作必须按“有数据”处理。 */
  certain: boolean
}

export interface NoteListDeps extends RecoveryDeps {
  root: string
  /** 读取单条笔记；读取失败抛错。 */
  noteRecordOf(dir: string, fileName: string, book: NoteBookRef): Promise<NoteFileRecord | null>
  forget(path: string): void
}

/**
 * 列出某本书的笔记并报告完整性：单条笔记读取失败只置 certain=false（其余笔记照常可列），
 * 目录本身不可读或归属不明时按该书报 data-corrupt，避免调用方把不确定当成“没有笔记”。
 */
export async function probeBookNotes(deps: NoteListDeps, book: NoteBookRef): Promise<NoteListProbe> {
  const dir = await requireBookDir(deps.root, book.id)
  if (!dir) return { records: [], certain: true }
  const recovery = await recoverHiddenNotes(dir, deps)
  for (const path of recovery.recovered) deps.forget(path)
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (isNotFound(error)) return { records: [], certain: true }
    throw new NoteFileError('data-corrupt', '笔记目录不可读，无法确认笔记内容', { cause: error })
  }
  const records: NoteFileRecord[] = []
  let uncertain = recovery.uncertain
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.') || !entry.name.endsWith('.md')) continue
    try {
      const note = await deps.noteRecordOf(dir, entry.name, book)
      if (note) records.push(note)
    } catch {
      uncertain = true
    }
  }
  if (!uncertain) uncertain = await reclaimHistoryGarbage(dir, records, recovery.pending, deps)
  return {
    records: records.sort((left, right) => {
      if (left.kind !== right.kind) return left.kind === 'book' ? -1 : 1
      return right.updatedAt - left.updatedAt
    }),
    certain: !uncertain,
  }
}
