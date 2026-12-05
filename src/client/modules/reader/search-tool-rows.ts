import type { TextFn } from '../../lib/types.ts'
import type { SearchTarget } from '../../../shared/contracts/search.ts'
import { metadataFieldLabelKey } from '../notes/search-results.ts'

export interface SearchToolRowShape {
  key: string
  index: number
  target: SearchTarget
}

export interface SearchToolRowGroup<T extends SearchToolRowShape> {
  target: SearchTarget
  rows: T[]
}

export interface ReaderToolRow extends SearchToolRowShape {
  title: string
  snippet: string
  address?: string
}

export function searchRowTitle(t: TextFn, kind: string, value: any): string {
  if (kind === 'text') return `${value.bookTitle} · ${value.chapterTitle}`
  if (kind === 'annotation') {
    const label = value.noteKind === 'bookmark' ? t('bookmark') : t('searchTargetAnnotations')
    return `${value.bookTitle} · ${value.chapterTitle || value.chapterId} · ${label}`
  }
  if (kind === 'note') return `${value.bookTitle} · ${value.title} · ${t('searchTargetNotes')}`
  return `${value.bookTitle} · ${t(metadataFieldLabelKey(value.field))}`
}

/** Keep at least one row per non-empty target, then fill by round-robin up to `max`. */
export function pickSearchRows<T extends SearchToolRowShape>(
  groups: readonly SearchToolRowGroup<T>[],
  max: number,
): T[] {
  const picked: T[] = []
  const seen = new Set<string>()
  const push = (row: T) => {
    if (picked.length >= max || seen.has(row.key)) return
    seen.add(row.key)
    picked.push(row)
  }
  for (const group of groups) {
    if (group.rows[0]) push(group.rows[0])
  }
  let index = 1
  while (picked.length < max) {
    let added = false
    for (const group of groups) {
      const row = group.rows[index]
      if (row) {
        push(row)
        added = true
      }
      if (picked.length >= max) break
    }
    if (!added) break
    index += 1
  }
  const order = new Map(groups.map((group, groupIndex) => [group.target, groupIndex]))
  return picked.sort((left, right) => {
    const leftOrder = order.get(left.target) ?? 0
    const rightOrder = order.get(right.target) ?? 0
    return leftOrder - rightOrder || left.index - right.index
  })
}
