import { notesPath } from '../notes/store.ts'
import { readJsonStrict, writeJson } from '../../lib/fs-json.ts'
import { enqueueWrite } from '../../lib/write-queue.ts'
import { blockIndexAtOffset, blockOffsets } from './block-offsets.ts'
import { chapterText, type Chapter } from './formats.ts'
import { loadProgress, saveProgress } from './progress-store.ts'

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
  [key: string]: unknown
}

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

function samePosition(left: NoteLike, right: NoteLike): boolean {
  return left.chapterId === right.chapterId
    && left.blockIndex === right.blockIndex
    && left.offset === right.offset
    && left.start === right.start
    && left.end === right.end
}

export interface ChapterMigrationInput {
  dataDir: string
  bookId: string
  oldChapters: readonly Chapter[]
  newChapters: readonly Chapter[]
}

/** 版本升级重解析后把进度与批注的章节引用迁移到新章节 id；无法消歧的记录保持原样。 */
export async function migrateChapterReferences({
  dataDir,
  bookId,
  oldChapters,
  newChapters,
}: ChapterMigrationInput): Promise<void> {
  if (oldChapters.length === 0 || newChapters.length === 0) return
  const oldById = new Map(oldChapters.map(chapter => [chapter.id, chapter]))
  const newById = new Map(newChapters.map(chapter => [chapter.id, chapter]))
  const mapping = buildChapterMapping(oldChapters, newChapters)
  await migrateProgress(dataDir, bookId, oldById, mapping, newById)
  await migrateNotes(dataDir, bookId, oldById, mapping, newChapters)
}

async function migrateProgress(
  dataDir: string,
  bookId: string,
  oldById: Map<string, Chapter>,
  mapping: Map<string, string>,
  newById: Map<string, Chapter>,
): Promise<void> {
  await enqueueWrite(`progress:${dataDir}`, async () => {
    const progress = await loadProgress(dataDir)
    const entry = progress[bookId]
    const oldId = entry?.chapterId
    if (!entry || !oldId || !oldById.has(oldId)) return
    const mapped = mapping.get(oldId)
    if (!mapped || mapped === oldId) return
    const chapter = newById.get(mapped)
    progress[bookId] = { ...entry, chapterId: mapped, ...(chapter ? { chapterTitle: chapter.title } : {}) }
    await saveProgress(dataDir, progress)
  })
}

async function migrateNotes(
  dataDir: string,
  bookId: string,
  oldById: Map<string, Chapter>,
  mapping: Map<string, string>,
  newChapters: readonly Chapter[],
): Promise<void> {
  const path = notesPath(dataDir, bookId)
  const newById = new Map(newChapters.map(chapter => [chapter.id, chapter]))
  await enqueueWrite(path, async () => {
    const stored = await readJsonStrict<NoteLike[] | null>(path, [])
    if (!Array.isArray(stored) || stored.length === 0) return
    let changed = false
    const next = stored.map(note => {
      const oldId = typeof note?.chapterId === 'string' ? note.chapterId : ''
      if (!oldId || !oldById.has(oldId)) return note
      const mapped = mapping.get(oldId)
      if (!mapped) {
        // 标题或内容锚点无法消歧：仅当引文只出现在一个新章节时才按批注重定位。
        const candidates = chaptersWithQuote(newChapters, note)
        if (candidates.length !== 1) return note
        const rewritten = rewriteNote(note, candidates[0])
        if (!rewritten || samePosition(note, rewritten)) return note
        changed = true
        return rewritten
      }
      const chapter = newById.get(mapped)
      if (!chapter) return note
      const rewritten = mapped === oldId
        ? (() => {
          const located = locateInChapter(chapter, note)
          if (!located) return null
          const candidate = { ...note, ...located }
          return samePosition(note, candidate) ? null : candidate
        })()
        : rewriteNote(note, chapter)
      if (!rewritten) return note
      changed = true
      return rewritten
    })
    if (changed) await writeJson(path, next)
  })
}
