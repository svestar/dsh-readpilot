import { randomBytes } from 'node:crypto'
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  DOC_ID_PATTERN, HISTORY_COMMITTED_FILE, HISTORY_DIR, HISTORY_ID_PATTERN, atomicWrite, isNotFound,
} from './paths.ts'
import {
  readBoundDoc, readSnapshots, setFrontMatterField, type ReadText, type RenameFile,
} from './snapshots.ts'

export type HistoryOwner = 'hidden' | 'other' | 'unknown'
export type HiddenHistoryLookup = { status: 'ok'; source: string | null } | { status: 'uncertain' }
export interface MigrationDeps {
  readText: ReadText
  renameFile: RenameFile
}

async function pathState(path: string): Promise<boolean | null> {
  try {
    await stat(path)
    return true
  } catch (error) {
    return isNotFound(error) ? false : null
  }
}

function isHiddenSnapshot(
  item: Record<string, string>, id: string, kind: 'book' | 'topic', meta: Record<string, string>, bookId: string | undefined,
): boolean {
  const created = Number(meta.created)
  return Number.isFinite(created) && created > 0 && item.id === id && item.kind === kind
    && item.bookId === bookId && Number(item.created) === created
}

export async function historyDirOwner(
  historyDir: string, id: string, kind: 'book' | 'topic', meta: Record<string, string>,
  bookId: string | undefined, readText: ReadText,
): Promise<HistoryOwner> {
  const exists = await pathState(historyDir)
  if (exists === null) return 'unknown'
  if (!exists) return 'other'
  const hiddenDocId = meta.docId && DOC_ID_PATTERN.test(meta.docId) ? meta.docId : undefined
  let bound: string | null
  let metas: Record<string, string>[]
  try {
    bound = await readBoundDoc(historyDir, readText)
    metas = await readSnapshots(historyDir, readText)
  } catch {
    return 'unknown'
  }
  if (bound !== null) {
    if (hiddenDocId) return bound === hiddenDocId ? 'hidden' : 'other'
    return metas.some(item => isHiddenSnapshot(item, id, kind, meta, bookId)) ? 'hidden' : 'other'
  }
  if (hiddenDocId) {
    return metas.some(item => item.docId === hiddenDocId && isHiddenSnapshot(item, id, kind, meta, bookId)) ? 'hidden' : 'other'
  }
  return metas.length > 0 && metas.some(item => isHiddenSnapshot(item, id, kind, meta, bookId)) ? 'hidden' : 'other'
}

// 只迁移唯一且归属明确的隐藏历史来源；多个 stale 或归属不明时保守保留，交由待恢复项保护跳过 GC。
export async function hiddenHistorySource(
  dir: string, id: string, kind: 'book' | 'topic', meta: Record<string, string>,
  bookId: string | undefined, tag: string, readText: ReadText,
): Promise<HiddenHistoryLookup> {
  const historyRoot = join(dir, HISTORY_DIR)
  let names: string[]
  try {
    names = await readdir(historyRoot)
  } catch (error) {
    if (!isNotFound(error)) return { status: 'uncertain' }
    names = []
  }
  const stalePrefix = `${id}.stale-`
  const stale = names.filter(name => name.startsWith(stalePrefix) && /^[0-9a-f]+$/.test(name.slice(stalePrefix.length))).sort()
  if (stale.length > 1) return { status: 'uncertain' }
  const sources: string[] = []
  const trash = join(historyRoot, `${id}.removing-${tag}`)
  const trashState = await pathState(trash)
  if (trashState === null) return { status: 'uncertain' }
  if (trashState) sources.push(trash)
  else {
    const current = join(historyRoot, id)
    const owner = await historyDirOwner(current, id, kind, meta, bookId, readText)
    if (owner === 'unknown') return { status: 'uncertain' }
    if (owner === 'hidden') sources.push(current)
  }
  if (stale.length === 1) {
    const stalePath = join(historyRoot, stale[0])
    const owner = await historyDirOwner(stalePath, id, kind, meta, bookId, readText)
    if (owner === 'unknown') return { status: 'uncertain' }
    if (owner === 'hidden') sources.push(stalePath)
  }
  if (sources.length > 1) return { status: 'uncertain' }
  return { status: 'ok', source: sources[0] ?? null }
}

// 先在暂存目录复制并改写快照，再整体改名到新 id 目录；任一步失败清理暂存，不改动旧历史。
export async function migrateHiddenHistory(
  dir: string, newId: string, source: string | null, deps: MigrationDeps,
): Promise<boolean> {
  if (!source) return true
  const historyRoot = join(dir, HISTORY_DIR)
  const staging = join(historyRoot, `${newId}.staging-${randomBytes(4).toString('hex')}`)
  const destination = join(historyRoot, newId)
  try {
    if (await pathState(destination) !== false) return false
    const entries = await readdir(source, { withFileTypes: true })
    await mkdir(staging, { recursive: true })
    let copied = 0
    for (const entry of entries) {
      if (!entry.isFile() || entry.name === HISTORY_COMMITTED_FILE) continue
      const raw = await deps.readText(join(source, entry.name))
      let content = raw
      if (HISTORY_ID_PATTERN.test(entry.name)) {
        const updated = setFrontMatterField(raw, 'id', newId)
        if (updated === null) throw new Error('快照缺少 front-matter')
        content = updated
      }
      await atomicWrite(join(staging, entry.name), content, deps.renameFile)
      copied += 1
    }
    if (copied === 0) {
      await rm(staging, { recursive: true, force: true }).catch(() => {})
      return true
    }
    await deps.renameFile(staging, destination)
    return true
  } catch {
    await rm(staging, { recursive: true, force: true }).catch(() => {})
    return false
  }
}

export async function discardHistoryDestination(dir: string, id: string): Promise<void> {
  await rm(join(dir, HISTORY_DIR, id), { recursive: true, force: true }).catch(() => {})
}

export async function removeHistorySource(source: string): Promise<void> {
  await rm(source, { recursive: true, force: true }).catch(() => {})
}

export const HISTORY_STAGING_PATTERN = /^([A-Za-z0-9_-]{1,64})\.staging-([0-9a-f]+)$/
