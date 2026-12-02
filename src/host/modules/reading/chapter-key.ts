import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { ReaderError } from '../../lib/errors.ts'

export interface ChapterKeyTarget {
  id: string
  title: string
  page?: number
}

/** Resolve a chapter id, exact title, or 1-based ordinal. */
export function findChapterByKey<T extends ChapterKeyTarget>(chapters: readonly T[], key: unknown): T | undefined {
  if (typeof key === 'number') {
    if (!Number.isInteger(key) || key < 1) return undefined
    return chapters[key - 1]
  }
  if (typeof key !== 'string') return undefined
  const wanted = key.trim()
  if (!wanted) return undefined
  const lowered = wanted.toLowerCase()
  return chapters.find(chapter => chapter.id === wanted)
    ?? chapters.find(chapter => chapter.title === wanted)
    ?? chapters.find(chapter => chapter.title.toLowerCase() === lowered)
}

export function chapterNotFound(language: WorkspaceLanguage, key: unknown, chapters: readonly ChapterKeyTarget[]): ReaderError {
  const sample = chapters
    .slice(0, 8)
    .map(chapter => `${chapter.id} ${chapter.title}`)
    .join('; ')
  const message = language === 'en'
    ? `Chapter not found: ${String(key)}${sample ? `. Candidates: ${sample}` : ''}`
    : `找不到章节：${String(key)}${sample ? `。候选：${sample}` : ''}`
  return new ReaderError('chapter-not-found', message)
}
