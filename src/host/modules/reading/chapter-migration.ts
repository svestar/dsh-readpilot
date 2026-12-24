import { notesPath } from '../notes/store.ts'
import { readJsonStrict, writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import { blockIndexAtOffset, blockOffsets } from './block-offsets.ts'
import { chapterText, type Chapter } from './formats.ts'
import { loadProgress, saveProgress } from './progress-store.ts'
import type { ReadingProgress } from '../../../shared/contracts/library.ts'

const MIN_CONTENT_ANCHOR = 4

interface NoteLike {
  chapterId?: unknown
  quote?: unknown
  blockIndex?: unknown
  offset?: unknown
  start?: unknown
  end?: unknown
  quotePrefix?: unknown
  quoteSuffix?: unknown
  chapterMigrationVersion?: unknown
  chapterUnresolved?: unknown
  [key: string]: unknown
}

type StoredProgress = ReadingProgress & { chapterMigrationVersion?: number }

interface Relocated {
  blockIndex: number
  offset: number
  start: number
  end: number
}

function squash(value: string): string {
  return value.replace(/\s+/g, '')
}

function normalizedTitle(chapter: Chapter): string {
  return chapter.title.trim().replace(/\s+/g, ' ')
}

/**
 * 解析版本升级重解析后按标题与内容锚点把旧章节 id 映射到新章节：
 * 唯一标题优先；重名时用整章内容消歧；没有标题候选时用旧章节内容（精确或唯一包含）定位。
 * 无法唯一确定时不在映射中给出结果。
 */
export function buildChapterMapping(oldChapters: readonly Chapter[], newChapters: readonly Chapter[]): Map<string, string> {
  const entries = newChapters.map(chapter => ({
    chapter,
    title: normalizedTitle(chapter),
    content: squash(chapterText(chapter)),
  }))
  const mapping = new Map<string, string>()
  for (const old of oldChapters) {
    const title = normalizedTitle(old)
    const content = squash(chapterText(old))
    let matches = title ? entries.filter(entry => entry.title === title) : []
    if (matches.length > 1 && content) {
      const exact = matches.filter(entry => entry.content === content)
      if (exact.length === 1) matches = exact
    }
    if (matches.length === 1) {
      mapping.set(old.id, matches[0].chapter.id)
      continue
    }
    if (matches.length > 1 || content.length < MIN_CONTENT_ANCHOR) continue
    const exact = entries.filter(entry => entry.content && entry.content === content)
    if (exact.length === 1) {
      mapping.set(old.id, exact[0].chapter.id)
      continue
    }
    if (exact.length > 1) continue
    const contained = entries.filter(entry => entry.content && entry.content.includes(content))
    if (contained.length === 1) mapping.set(old.id, contained[0].chapter.id)
  }
  return mapping
}

function findOccurrence(
  text: string,
  needle: string,
  preferred: number,
  prefix: string,
  suffix: string,
): { start: number; end: number } | null {
  let best: { start: number; end: number; score: number } | null = null
  let index = text.indexOf(needle)
  while (index !== -1) {
    const before = prefix ? text.slice(Math.max(0, index - prefix.length), index) : ''
    const after = suffix ? text.slice(index + needle.length, index + needle.length + suffix.length) : ''
    const mismatch = (prefix && before !== prefix ? 100000 : 0) + (suffix && after !== suffix ? 100000 : 0)
    const score = Math.abs(index - preferred) + mismatch
    if (!best || score < best.score) best = { start: index, end: index + needle.length, score }
    index = text.indexOf(needle, index + 1)
  }
  return best ? { start: best.start, end: best.end } : null
}

function locateInChapter(chapter: Chapter, note: NoteLike): Relocated | null {
  const quote = typeof note.quote === 'string' ? note.quote : ''
  if (!quote) return null
  const stripped = quote.replace(/^[\s•·▪◦●]+/, '')
  const needle = stripped || quote
  const prefix = typeof note.quotePrefix === 'string' ? note.quotePrefix : ''
  const suffix = typeof note.quoteSuffix === 'string' ? note.quoteSuffix : ''
  const preferred = typeof note.start === 'number' && Number.isFinite(note.start) ? note.start : 0
  const found = findOccurrence(chapterText(chapter), needle, preferred, prefix, suffix)
  if (!found) return null
  const offsets = blockOffsets(chapter.blocks)
  const blockIndex = chapter.blocks.length > 0 ? blockIndexAtOffset(chapter.blocks, found.start) : 0
  const blockLength = chapter.blocks[blockIndex]?.text?.length ?? 0
  const offset = Math.max(0, Math.min(blockLength, found.start - (offsets[blockIndex] ?? 0)))
  return { blockIndex, offset, start: found.start, end: found.start + needle.length }
}

function clampedPosition(chapter: Chapter, note: NoteLike): Relocated | null {
  const blockIndex = typeof note.blockIndex === 'number' && Number.isInteger(note.blockIndex) ? note.blockIndex : 0
  const offset = typeof note.offset === 'number' && Number.isInteger(note.offset) ? note.offset : 0
  const index = chapter.blocks.length > 0 ? Math.min(Math.max(0, blockIndex), chapter.blocks.length - 1) : 0
  const length = chapter.blocks[index]?.text?.length ?? 0
  const nextOffset = index === blockIndex ? Math.min(Math.max(0, offset), length) : 0
  if (index === blockIndex && nextOffset === offset) return null
  const start = (blockOffsets(chapter.blocks)[index] ?? 0) + nextOffset
  return { blockIndex: index, offset: nextOffset, start, end: start }
}

function chaptersWithQuote(chapters: readonly Chapter[], note: NoteLike): Chapter[] {
  const quote = typeof note.quote === 'string' ? note.quote : ''
  if (!quote) return []
  const stripped = quote.replace(/^[\s•·▪◦●]+/, '')
  const needle = stripped || quote
  if (!needle) return []
  return chapters.filter(chapter => chapterText(chapter).includes(needle))
}

function rewriteNote(note: NoteLike, chapter: Chapter): NoteLike | null {
  const located = locateInChapter(chapter, note) ?? clampedPosition(chapter, note)
  if (located) return { ...note, chapterId: chapter.id, ...located }
  return note.chapterId === chapter.id ? null : { ...note, chapterId: chapter.id }
}

export interface ChapterMigrationInput {
  dataDir: string
  bookId: string
  oldChapters: readonly Chapter[]
  newChapters: readonly Chapter[]
  /** 目标解析版本：每个被处理的记录都带上幂等标记，重试时跳过已完成项。 */
  targetVersion: number
}

/** 同路径内容已改变时无法信任旧章节引用：保留记录并全部标记未对应，不跨版本强行映射。 */
export async function markChapterReferencesUnresolved({ dataDir, bookId }: { dataDir: string; bookId: string }): Promise<void> {
  await enqueueWrite(`progress:${dataDir}`, async () => {
    const progress = await loadProgress(dataDir) as Record<string, StoredProgress>
    const entry = progress[bookId]
    if (!entry || entry.chapterUnresolved === true) return
    progress[bookId] = { ...entry, chapterUnresolved: true }
    await saveProgress(dataDir, progress)
  })
  const path = notesPath(dataDir, bookId)
  await enqueueWrite(path, async () => {
    const stored = await readJsonStrict<NoteLike[] | null>(path, [])
    if (!Array.isArray(stored) || stored.length === 0) return
    let changed = false
    const next = stored.map(note => {
      if (note?.chapterUnresolved === true) return note
      changed = true
      return { ...note, chapterUnresolved: true }
    })
    if (changed) await writeJson(path, next)
  })
}

/** 版本升级重解析后把进度与批注的章节引用迁移到新章节 id；无法消歧的记录保留并显式标记。 */
export async function migrateChapterReferences({
  dataDir,
  bookId,
  oldChapters,
  newChapters,
  targetVersion,
}: ChapterMigrationInput): Promise<void> {
  if (oldChapters.length === 0 || newChapters.length === 0) return
  const oldById = new Map(oldChapters.map(chapter => [chapter.id, chapter]))
  const newById = new Map(newChapters.map(chapter => [chapter.id, chapter]))
  const mapping = buildChapterMapping(oldChapters, newChapters)
  await migrateProgress(dataDir, bookId, oldById, mapping, newById, targetVersion)
  await migrateNotes(dataDir, bookId, oldById, mapping, newChapters, targetVersion)
}

async function migrateProgress(
  dataDir: string,
  bookId: string,
  oldById: Map<string, Chapter>,
  mapping: Map<string, string>,
  newById: Map<string, Chapter>,
  targetVersion: number,
): Promise<void> {
  await enqueueWrite(`progress:${dataDir}`, async () => {
    const progress = await loadProgress(dataDir) as Record<string, StoredProgress>
    const entry = progress[bookId]
    if (!entry) return
    const version = typeof entry.chapterMigrationVersion === 'number' ? entry.chapterMigrationVersion : 0
    if (version >= targetVersion) return
    if (entry.chapterUnresolved === true) {
      progress[bookId] = { ...entry, chapterMigrationVersion: targetVersion }
      await saveProgress(dataDir, progress)
      return
    }
    const oldId = entry.chapterId
    if (!oldId || !oldById.has(oldId)) return
    const mapped = mapping.get(oldId)
    if (!mapped) {
      // 章节无法消歧：即使旧 id 被新章节按位置复用，也标记为未对应，避免阅读器误恢复。
      progress[bookId] = { ...entry, chapterUnresolved: true, chapterMigrationVersion: targetVersion }
    } else {
      const next: StoredProgress = { ...entry, chapterId: mapped, chapterMigrationVersion: targetVersion }
      const chapter = newById.get(mapped)
      if (chapter) next.chapterTitle = chapter.title
      delete next.chapterUnresolved
      progress[bookId] = next
    }
    await saveProgress(dataDir, progress)
  })
}

function markNote(note: NoteLike, targetVersion: number, unresolved: boolean): NoteLike {
  const next: NoteLike = { ...note, chapterMigrationVersion: targetVersion }
  if (unresolved) next.chapterUnresolved = true
  else delete next.chapterUnresolved
  return next
}

async function migrateNotes(
  dataDir: string,
  bookId: string,
  oldById: Map<string, Chapter>,
  mapping: Map<string, string>,
  newChapters: readonly Chapter[],
  targetVersion: number,
): Promise<void> {
  const path = notesPath(dataDir, bookId)
  const newById = new Map(newChapters.map(chapter => [chapter.id, chapter]))
  await enqueueWrite(path, async () => {
    const stored = await readJsonStrict<NoteLike[] | null>(path, [])
    if (!Array.isArray(stored) || stored.length === 0) return
    let changed = false
    const next = stored.map(note => {
      const version = typeof note?.chapterMigrationVersion === 'number' ? note.chapterMigrationVersion : 0
      if (version >= targetVersion) return note
      const oldId = typeof note?.chapterId === 'string' ? note.chapterId : ''
      if (!oldId || !oldById.has(oldId)) return note
      const uniqueChapter = (): Chapter | null => {
        const candidates = chaptersWithQuote(newChapters, note)
        return candidates.length === 1 ? candidates[0] : null
      }
      if (note.chapterUnresolved === true) {
        const chapter = uniqueChapter()
        const rewritten = chapter ? rewriteNote(note, chapter) : null
        changed = true
        return rewritten ? markNote(rewritten, targetVersion, false) : markNote(note, targetVersion, true)
      }
      const mapped = mapping.get(oldId)
      if (!mapped) {
        const chapter = uniqueChapter()
        const rewritten = chapter ? rewriteNote(note, chapter) : null
        changed = true
        return rewritten ? markNote(rewritten, targetVersion, false) : markNote(note, targetVersion, true)
      }
      const chapter = newById.get(mapped)
      if (!chapter) {
        changed = true
        return markNote(note, targetVersion, true)
      }
      const rewritten = mapped === oldId
        ? (() => {
          const located = locateInChapter(chapter, note)
          return located ? { ...note, ...located } : note
        })()
        : rewriteNote(note, chapter)
      changed = true
      return rewritten ? markNote(rewritten, targetVersion, false) : markNote(note, targetVersion, true)
    })
    if (changed) await writeJson(path, next)
  })
}
