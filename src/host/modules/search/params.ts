import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import type { SearchTarget } from '../../../shared/contracts/search.ts'
import { ReaderError } from '../../lib/errors.ts'

export const MAX_SEARCH_RESULTS = 5000
export const ALL_SEARCH_TARGETS: SearchTarget[] = ['text', 'annotations', 'notes', 'metadata']

function localized(language: WorkspaceLanguage, zh: string, en: string): string {
  return language === 'en' ? en : zh
}

export function searchTargets(value: unknown, language: WorkspaceLanguage): SearchTarget[] {
  if (value === undefined) return ['text']
  if (!Array.isArray(value) || value.length === 0) {
    throw new ReaderError(
      'invalid-search-target',
      localized(language, 'targets 必须是非空数组', 'Search targets must be a non-empty array'),
    )
  }
  const wanted = new Set<SearchTarget>()
  for (const item of value) {
    if (!ALL_SEARCH_TARGETS.includes(item as SearchTarget)) {
      throw new ReaderError(
        'invalid-search-target',
        localized(
          language,
          `不支持的检索目标：${String(item)}；可用 text、annotations、notes、metadata`,
          `Unsupported search target: ${String(item)}; use text, annotations, notes or metadata`,
        ),
      )
    }
    wanted.add(item as SearchTarget)
  }
  return ALL_SEARCH_TARGETS.filter(target => wanted.has(target))
}

export function searchOffset(value: unknown, language: WorkspaceLanguage): number {
  if (value === undefined || value === null || value === '') return 0
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(numeric) || numeric < 0) {
    throw new ReaderError(
      'invalid-search-offset',
      localized(language, 'offset 必须是非负整数', 'Search offset must be a non-negative integer'),
    )
  }
  return Math.min(numeric, MAX_SEARCH_RESULTS)
}
