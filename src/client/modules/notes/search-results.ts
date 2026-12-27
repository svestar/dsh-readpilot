import type { SearchHit, SearchMode, SearchTarget } from '../../../shared/contracts/search.ts'
import type { CallRpc, SearchResults, TextFn } from '../../lib/types.ts'

export const SEARCH_TARGETS: SearchTarget[] = ['text', 'annotations', 'notes', 'metadata']
export const MAX_MERGED_RESULTS = 5000

export interface SearchRequestGate {
  begin(): number
  isCurrent(request: number): boolean
  invalidate(): void
}

export function createSearchRequestGate(): SearchRequestGate {
  let current = 0
  return {
    begin() {
      current += 1
      return current
    },
    isCurrent(request) {
      return request === current
    },
    invalidate() {
      current += 1
    },
  }
}

export interface SearchRequestOptions {
  bookId: string
  query: string
  targets: SearchTarget[]
  limit: number
  mode?: SearchMode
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

/** Truncation messages: merged cap, per-target limit, and incomplete scan range are distinct. */
export function searchResultHintKeys(
  results: Pick<SearchResults, 'truncated' | 'resultCapped' | 'scanIncomplete'>,
): string[] {
  const keys: string[] = []
  if (results.resultCapped) keys.push('searchAllTruncated')
  else if (results.truncated) keys.push('searchTruncated')
  if (results.scanIncomplete) keys.push('searchScanIncomplete')
  return keys
}

/** Label for the provider that produced the text results; unknown providers keep their name. */
export function searchProviderLabel(provider: string, t: TextFn): string {
  if (provider === 'hybrid') return t('searchProviderHybrid')
  if (provider === 'semantic') return t('searchProviderSemantic')
  if (provider === 'literal') return t('searchProviderLiteral')
  return provider ? `${t('searchProviderCustom')} · ${provider}` : ''
}

/** 只有“provider 整体不可用”且来源为语义/混合时才提示语义不可用；部分降级一律用通用文案。 */
export function searchFallbackHintKey(
  results: Pick<SearchResults, 'fallbackFrom' | 'fallbackCause' | 'mode'>,
): string | null {
  if (!results.fallbackFrom) return null
  const { fallbackFrom: from, fallbackCause: cause } = results
  return cause === 'unavailable' && results.mode === 'literal' && (from === 'semantic' || from === 'hybrid')
    ? 'searchSemanticFallback'
    : 'searchProviderFallback'
}

function fairMerge(groups: SearchHit[][], cap: number): SearchHit[] {
  const merged: SearchHit[] = []
  let index = 0
  while (merged.length < cap) {
    let added = false
    for (const group of groups) {
      if (index >= group.length) continue
      merged.push(group[index])
      added = true
      if (merged.length >= cap) break
    }
    if (!added) break
    index += 1
  }
  return merged
}

function orderHits(hits: readonly SearchHit[]): SearchHit[] {
  return SEARCH_TARGETS.flatMap(target => hits.filter(hit => hit.kind === kindOf(target)))
}

/** Search each selected target separately so one group cannot crowd out the others. */
export async function fetchSearchResults(
  call: CallRpc,
  { bookId, query, targets, limit, mode = 'literal' }: SearchRequestOptions,
): Promise<SearchResults> {
  const selected = targets.length > 0 ? targets : ['text' as const]
  // Host 以 trim 后的检索词匹配；返回的 query 必须与它一致，高亮才不会偏移。
  const wanted = query.trim()
  const values = await Promise.all(selected.map(target => call('search', {
    bookId,
    query: wanted,
    targets: [target],
    limit,
    mode,
  })))
  const groups = values.map(value => Array.isArray(value.matches) ? value.matches as SearchHit[] : [])
  const allMatches = groups.flat()
  const capped = limit === 0 && allMatches.length > MAX_MERGED_RESULTS
  const matches = orderHits(capped ? fairMerge(groups, MAX_MERGED_RESULTS) : allMatches)
  const textIndex = selected.indexOf('text')
  const textValue = textIndex >= 0 ? values[textIndex] : undefined
  const localValues = values.filter((_, index) => selected[index] !== 'text')
  const textBooksScanned = Number(textValue?.booksScanned) || 0
  const textBooksTotal = Number(textValue?.booksTotal) || 0
  const localBooksScanned = localValues.reduce(
    (max, value) => Math.max(max, Number(value.localBooksScanned ?? value.booksScanned) || 0),
    0,
  )
  const localBooksTotal = localValues.reduce(
    (max, value) => Math.max(max, Number(value.localBooksTotal ?? value.booksTotal) || 0),
    0,
  )
  return {
    query: wanted,
    matches,
    truncated: capped || values.some(value => value.truncated === true),
    resultCapped: capped,
    scanIncomplete: (textBooksTotal > 0 && textBooksScanned < textBooksTotal)
      || (localBooksTotal > 0 && localBooksScanned < localBooksTotal),
    provider: typeof textValue?.provider === 'string' ? textValue.provider : '',
    mode: textValue?.mode === 'hybrid' || textValue?.mode === 'semantic' ? textValue.mode : 'literal',
    fallbackFrom: typeof textValue?.fallback?.from === 'string' ? textValue.fallback.from : undefined,
    fallbackCause: textValue?.fallback?.cause === 'unavailable' || textValue?.fallback?.cause === 'partial'
      ? textValue.fallback.cause
      : undefined,
    textBooksScanned,
    textBooksTotal,
    localBooksScanned,
    localBooksTotal,
    unreadable: values.some(value => value.unreadable === true),
    localTruncated: values.some(value => value.localTruncated === true),
    localSkipped: values.reduce(
      (sum, value) => sum + (Array.isArray(value.localSkipped) ? value.localSkipped.length : 0),
      0,
    ),
  }
}
