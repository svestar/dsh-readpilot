import type { ProgressMap, ReadingProgress } from '../../../shared/contracts/library.ts'
import { pathsFor } from '../../lib/data-paths.ts'
import { readJsonStrict, writeJson } from '../../lib/fs-json.ts'

/** 只暴露阅读进度的公开字段，避免把内部记录结构带过 RPC。 */
export function readingProgressEntry(progress: ProgressMap, bookId: unknown): ReadingProgress | null {
  if (typeof bookId !== 'string' || !bookId) return null
  const value = progress[bookId]
  if (!value || typeof value !== 'object') return null
  const entry: ReadingProgress = {}
  if (typeof value.chapterId === 'string') entry.chapterId = value.chapterId
  if (typeof value.chapterTitle === 'string') entry.chapterTitle = value.chapterTitle
  if (typeof value.chapterFraction === 'number' && Number.isFinite(value.chapterFraction)) entry.chapterFraction = value.chapterFraction
  if (typeof value.percent === 'number' && Number.isFinite(value.percent)) entry.percent = value.percent
  if (typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt)) entry.updatedAt = value.updatedAt
  if (value.chapterUnresolved === true) entry.chapterUnresolved = true
  return Object.keys(entry).length > 0 ? entry : null
}

/** 进度文件损坏时必须报错：写成默认值会把用户全部进度抹掉。 */
export async function loadProgress(dataDir: string): Promise<ProgressMap> {
  return readJsonStrict<ProgressMap>(pathsFor(dataDir).progress, {})
}

export async function saveProgress(dataDir: string, progress: ProgressMap): Promise<void> {
  await writeJson(pathsFor(dataDir).progress, progress)
}
