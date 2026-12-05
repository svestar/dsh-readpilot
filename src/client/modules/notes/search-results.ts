import type { SearchHit, SearchTarget } from '../../../shared/contracts/search.ts'
import type { CallRpc, SearchResults } from '../../lib/types.ts'

export const SEARCH_TARGETS: SearchTarget[] = ['text', 'annotations', 'notes', 'metadata']

export interface SearchRequestOptions {
  bookId: string
  query: string
  targets: SearchTarget[]
  limit: number
}

function kindOf(target: SearchTarget): SearchHit['kind'] {
  if (target === 'annotations') return 'annotation'
  if (target === 'notes') return 'note'
  return target
}

export function searchTargetLabelKey(target: SearchTarget): string {
  if (target === 'annotations') return 'searchTargetAnnotations'
  if (target === 'notes') return 'searchTargetNotes'
  if (target === 'metadata') return 'searchTargetMetadata'
  return 'searchTargetText'
}

export function metadataFieldLabelKey(field: 'title' | 'author' | 'tag'): string {
  if (field === 'author') return 'searchMetaAuthor'
  if (field === 'tag') return 'searchMetaTag'
  return 'searchMetaTitle'
}

export function groupSearchHits(hits: readonly SearchHit[]): Array<{ target: SearchTarget; hits: SearchHit[] }> {
  return SEARCH_TARGETS
    .map(target => ({ target, hits: hits.filter(hit => hit.kind === kindOf(target)) }))
    .filter(group => group.hits.length > 0)
}

/** Toggle one target while keeping canonical order and at least one selection. */
export function toggleSearchTarget(previous: SearchTarget[], target: SearchTarget): SearchTarget[] {
  if (previous.includes(target)) {
    return previous.length === 1 ? previous : previous.filter(item => item !== target)
  }
  return SEARCH_TARGETS.filter(item => item === target || previous.includes(item))
}

/** Search each selected target separately so one group cannot crowd out the others. */
export async function fetchSearchResults(
  call: CallRpc,
  { bookId, query, targets, limit }: SearchRequestOptions,
): Promise<SearchResults> {
  const selected = targets.length > 0 ? targets : ['text' as const]
  const values = await Promise.all(selected.map(target => call('search', {
    bookId,
    query,
    targets: [target],
    limit,
  })))
  const matches: SearchHit[] = values.flatMap(value => Array.isArray(value.matches) ? value.matches : [])
  return {
    matches,
    truncated: values.some(value => value.truncated === true),
    booksScanned: values.reduce((max, value) => Math.max(max, Number(value.booksScanned) || 0), 0),
    booksTotal: values.reduce((max, value) => Math.max(max, Number(value.booksTotal) || 0), 0),
    unreadable: values.some(value => value.unreadable === true),
    localTruncated: values.some(value => value.localTruncated === true),
    localSkipped: values.reduce(
      (sum, value) => sum + (Array.isArray(value.localSkipped) ? value.localSkipped.length : 0),
      0,
    ),
  }
}
