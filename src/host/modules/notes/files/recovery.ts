import { randomBytes } from 'node:crypto'
import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  BOOK_NOTE_FILE, HISTORY_DIR, NOTE_ID_PATTERN, assertInside, atomicWrite, hashOf, isNotFound, parseFrontMatter, slugify,
} from './paths.ts'
import {
  discardHistoryDestination, hiddenHistorySource, migrateHiddenHistory, removeHistorySource,
} from './migrate.ts'
import { setFrontMatterField, type ReadText, type RenameFile } from './snapshots.ts'

const NOTE_TEMP_PATTERN = /^\.removing-([0-9a-f]+)(?:\.(.+))?\.tmp$/

export interface PendingRemoval {
  tag: string
  id?: string
}
export interface RecoveryDeps {
  readText: ReadText
  renameFile: RenameFile
  bookId?: string
}
export function noteTempName(fileName: string, tag: string): string {
  return `.removing-${tag}.${fileName}.tmp`
}

function parseNoteTemp(name: string): { tag: string; fileName?: string } | null {
  const match = NOTE_TEMP_PATTERN.exec(name)
  if (!match) return null
  const fileName = match[2]
  const valid = fileName !== undefined && fileName.endsWith('.md') && !fileName.startsWith('.') && !/[\\/]/.test(fileName)
  return { tag: match[1], fileName: valid ? fileName : undefined }
}

async function pathState(path: string): Promise<boolean | null> {
  try {
    await stat(path)
    return true
  } catch (error) {
    return isNotFound(error) ? false : null
  }
}

async function targetFree(path: string): Promise<boolean | null> {
  const exists = await pathState(path)
  return exists === null ? null : !exists
}

async function freeName(dir: string, base: string): Promise<string | null> {
  for (let index = 1; ; index += 1) {
    const name = index === 1 ? `${base}.md` : `${base}-${index}.md`
    const free = await targetFree(join(dir, name))
    if (free === null) return null
    if (free) return name
  }
}

function hiddenKind(meta: Record<string, string>, fileName: string | undefined): 'book' | 'topic' {
  return meta.kind === 'book' || fileName === BOOK_NOTE_FILE ? 'book' : 'topic'
}

function noteIdFrom(meta: Record<string, string>, fileName: string | undefined, bookId: string | undefined): string | undefined {
  if (meta.id && NOTE_ID_PATTERN.test(meta.id)) return meta.id
  if (hiddenKind(meta, fileName) === 'book') return 'book'
  return fileName && bookId ? `file-${hashOf(`${bookId}/${fileName}`).slice(0, 12)}` : undefined
}

async function pickTargetName(dir: string, tempFileName: string | undefined, meta: Record<string, string>): Promise<string | null> {
  if (tempFileName) {
    const free = await targetFree(join(dir, tempFileName))
    if (free === null) return null
    if (free) return tempFileName
  }
  if (hiddenKind(meta, tempFileName) === 'book') {
    const free = await targetFree(join(dir, BOOK_NOTE_FILE))
    if (free === null) return null
    if (free) return BOOK_NOTE_FILE
    return freeName(dir, 'book-recovered')
  }
  return freeName(dir, slugify(meta.title || '未命名'))
}

async function freshRecoveredId(dir: string, visibleIds: Set<string>): Promise<string | null> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `recovered-${randomBytes(4).toString('hex')}`
    if (visibleIds.has(candidate)) continue
    const state = await pathState(join(dir, HISTORY_DIR, candidate))
    if (state === false) return candidate
    if (state === null) return null
  }
  return null
}

// 回滚失败留在书目录的隐藏临时笔记：解析元数据后尽量还原原文件名并恢复可见。
export async function recoverHiddenNotes(dir: string, deps: RecoveryDeps): Promise<{ pending: PendingRemoval[]; uncertain: boolean; recovered: string[] }> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    return { pending: [], uncertain: !isNotFound(error), recovered: [] }
  }
  const temps: Array<{ name: string; temp: { tag: string; fileName?: string } }> = []
  const visibleNames: string[] = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    // 隐藏笔记原子改写的中间文件（`.removing-….partial`）：只可能是崩溃遗留，直接删除，不参与恢复。
    if (entry.name.startsWith('.removing-') && entry.name.endsWith('.partial')) {
      await rm(join(dir, entry.name), { force: true }).catch(() => {})
      continue
    }
    const temp = parseNoteTemp(entry.name)
    if (temp) {
      temps.push({ name: entry.name, temp })
      continue
    }
    if (!entry.name.startsWith('.') && entry.name.endsWith('.md')) visibleNames.push(entry.name)
  }
  if (temps.length === 0) return { pending: [], uncertain: false, recovered: [] }
  const visibleIds = new Set<string>()
  let visibleUnknown = false
  for (const name of visibleNames) {
    try {
      const raw = await deps.readText(join(dir, name))
      const id = noteIdFrom(parseFrontMatter(raw).meta, name, deps.bookId)
      if (id) visibleIds.add(id)
      else visibleUnknown = true
    } catch (error) {
      if (!isNotFound(error)) visibleUnknown = true
    }
  }
  const pending: PendingRemoval[] = []
  const recovered: string[] = []
  let uncertain = false
  for (const { name, temp } of temps) {
    const source = join(dir, name)
    assertInside(dir, source)
    const pushPending = (id?: string) => {
      pending.push(id ? { tag: temp.tag, id } : { tag: temp.tag })
    }
    let raw: string
    try {
      raw = await deps.readText(source)
    } catch (error) {
      if (isNotFound(error)) continue
      uncertain = true
      pushPending(noteIdFrom({}, temp.fileName, deps.bookId))
      continue
    }
    const meta = parseFrontMatter(raw).meta
    const kind = hiddenKind(meta, temp.fileName)
    const id = noteIdFrom(meta, temp.fileName, deps.bookId)
    if (visibleUnknown) {
      pushPending(id)
      continue
    }
    if (id !== undefined && visibleIds.has(id)) {
      // id 与可见笔记冲突：分配新 id 并迁移属于隐藏笔记的历史，避免重复 id 与历史错配。
      const newId = await freshRecoveredId(dir, visibleIds)
      const rewritten = newId ? setFrontMatterField(raw, 'id', newId) : null
      const targetName = newId && rewritten !== null ? await pickTargetName(dir, temp.fileName, meta) : null
      if (!newId || rewritten === null || targetName === null) {
        uncertain = true
        pushPending(id)
        continue
      }
      const lookup = await hiddenHistorySource(dir, id, kind, meta, deps.bookId, temp.tag, deps.readText)
      const historySource = lookup.status === 'ok' ? lookup.source : null
      if (lookup.status === 'uncertain'
        || !(await migrateHiddenHistory(dir, newId, historySource, deps))) {
        uncertain = true
        pushPending(id)
        continue
      }
      const target = join(dir, targetName)
      assertInside(dir, target)
      const wrote = await atomicWrite(source, rewritten, deps.renameFile).then(() => true, () => false)
      if (!wrote) {
        if (historySource) await discardHistoryDestination(dir, newId)
        pushPending(id)
        continue
      }
      try {
        await deps.renameFile(source, target)
        visibleIds.add(newId)
        recovered.push(target)
        if (historySource) await removeHistorySource(historySource)
      } catch {
        const restored = await atomicWrite(source, raw, deps.renameFile).then(() => true, () => false)
        if (restored && historySource) await discardHistoryDestination(dir, newId)
        if (!restored) uncertain = true
        pushPending(restored ? id : newId)
      }
      continue
    }
    const targetName = await pickTargetName(dir, temp.fileName, meta)
    if (targetName === null) {
      uncertain = true
      pushPending(id)
      continue
    }
    const target = join(dir, targetName)
    assertInside(dir, target)
    try {
      await deps.renameFile(source, target)
      if (id) visibleIds.add(id)
      recovered.push(target)
    } catch {
      pushPending(id)
    }
  }
  return { pending, uncertain, recovered }
}
