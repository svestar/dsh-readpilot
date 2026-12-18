import { Modal, React, h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import { SearchMatchNav } from './SearchMatchNav.ts'
import { searchMatchNav, subscribeSearchMatchNav } from '../reader/search-match-store.ts'
import type { StateSetter } from '../../runtime.ts'
import type {
  CallRpc,
  MutableRef,
  Screen,
  SearchHit,
  SearchResults,
  SearchTarget,
  TextFn,
} from '../../lib/types.ts'
import {
  fetchSearchResults,
  groupSearchHits,
  metadataFieldLabelKey,
  SEARCH_TARGETS,
  searchResultHintKeys,
  searchTargetLabelKey,
} from './search-results.ts'

interface SearchPanelProps {
  t: TextFn
  open: boolean
  screen: Screen
  call: CallRpc
  searchInputRef: MutableRef<HTMLInputElement | null>
  searchQuery: string
  setSearchQuery: StateSetter<string>
  runSearch: () => Promise<void> | void
  searchBusy: boolean
  onClose: () => void
  searchError: string
  searchResults: SearchResults | null
  searchTargets: SearchTarget[]
  toggleSearchTarget: (target: SearchTarget) => void
  semanticAssist: boolean
  toggleSemanticAssist: () => void
  openSearchHit: (hit: SearchHit, query: string) => void
}

function hitKey(hit: SearchHit, index: number): string {
  if (hit.kind === 'text') return `text:${hit.bookId}:${hit.chapterId}:${hit.offset}:${index}`
  if (hit.kind === 'annotation') return `annotation:${hit.noteId}:${index}`
  if (hit.kind === 'note') return `note:${hit.noteId}:${index}`
  return `metadata:${hit.bookId}:${hit.field}:${index}`
}

function SearchHitRow({ t, hit, onOpen }: { t: TextFn; hit: SearchHit; onOpen: (hit: SearchHit) => void }) {
  if (hit.kind === 'metadata') {
    return h('div', { className: 'dsh-readpilot-search-result dsh-readpilot-search-result-static' },
      h('div', { className: 'dsh-readpilot-search-chapter' },
        `${t(metadataFieldLabelKey(hit.field))} · ${hit.bookTitle}`),
      h('div', { className: 'dsh-readpilot-search-snippet' }, hit.value))
  }
  const title = hit.kind === 'text'
    ? hit.chapterTitle
    : hit.kind === 'annotation'
      ? `${hit.chapterTitle || hit.chapterId} · ${hit.noteKind === 'bookmark' ? t('bookmark') : t('annotations')}`
      : `${hit.title} · ${hit.noteKind === 'book' ? t('bookNote') : t('noteKindTopic')}`
  return h('button', {
    type: 'button',
    className: 'dsh-readpilot-search-result',
    onClick: () => onOpen(hit),
  },
  h('div', { className: 'dsh-readpilot-search-chapter' }, title),
  h('div', { className: 'dsh-readpilot-search-snippet' }, hit.snippet))
}

function SearchResultGroups({ t, hits, onOpen }: {
  t: TextFn
  hits: SearchHit[]
  onOpen: (hit: SearchHit) => void
}) {
  return h('div', { className: 'dsh-readpilot-search-groups' },
    groupSearchHits(hits).map(group => h('section', {
      key: group.target,
      className: 'dsh-readpilot-search-section',
    },
    h('div', { className: 'dsh-readpilot-search-section-title' },
      `${t(searchTargetLabelKey(group.target))} · ${group.hits.length}`),
    h('div', { className: 'dsh-readpilot-search-list' },
      group.hits.map((hit, index) => h(SearchHitRow, {
        key: hitKey(hit, index),
        t,
        hit,
        onOpen,
      }))))))
}

function SearchTargetFilters({ t, targets, onToggle, disabled }: {
  t: TextFn
  targets: SearchTarget[]
  onToggle: (target: SearchTarget) => void
  disabled: boolean
}) {
  return h('div', { className: 'dsh-readpilot-search-targets' },
    SEARCH_TARGETS.map(target => h('button', {
      key: target,
      type: 'button',
      className: 'dsh-readpilot-search-target',
      'aria-pressed': targets.includes(target),
      disabled,
      onClick: () => onToggle(target),
    }, t(searchTargetLabelKey(target)))))
}

function scanRangeSummary(t: TextFn, results: SearchResults, targets: SearchTarget[]): string {
  const parts: string[] = []
  if (targets.includes('text') && results.textBooksTotal > 0) {
    parts.push(`${t('searchTargetText')} ${results.textBooksScanned}/${results.textBooksTotal}`)
  }
  if (targets.some(target => target !== 'text') && results.localBooksTotal > 0) {
    parts.push(`${t('searchLocalSources')} ${results.localBooksScanned}/${results.localBooksTotal}`)
  }
  return parts.join('；')
}

function SearchHintLines({ t, results, targets }: {
  t: TextFn
  results: SearchResults
  targets: SearchTarget[]
}) {
  const providerKey = results.provider === 'hybrid'
    ? 'searchProviderHybrid'
    : results.provider === 'semantic'
      ? 'searchProviderSemantic'
      : results.provider === 'literal' ? 'searchProviderLiteral' : ''
  return h('div', null,
    providerKey ? h('div', { className: 'dsh-readpilot-search-hint' }, t(providerKey)) : null,
    results.fallbackFrom ? h('div', { className: 'dsh-readpilot-search-hint' }, t('searchSemanticFallback')) : null,
    searchResultHintKeys(results).map(key => h('div', {
      key,
      className: 'dsh-readpilot-search-hint',
    }, key === 'searchScanIncomplete'
      ? `${t(key)}${scanRangeSummary(t, results, targets)}`
      : t(key))),
    results.unreadable
      ? h('div', { className: 'dsh-readpilot-search-hint' }, t('searchUnreadable'))
      : null,
    results.localSkipped > 0
      ? h('div', { className: 'dsh-readpilot-search-hint' }, t('searchLocalSkipped'))
      : null)
}

interface SearchAllDialogProps {
  t: TextFn
  call: CallRpc
  bookId: string
  query: string
  targets: SearchTarget[]
  mode: 'literal' | 'hybrid'
  onOpen: (hit: SearchHit, query: string) => void
  onClose: () => void
}

function SearchAllDialog({ t, call, bookId, query, targets, mode, onOpen, onClose }: SearchAllDialogProps) {
  const [results, setResults] = React.useState<SearchResults | null>(null)
  const [error, setError] = React.useState('')
  const targetKey = targets.join(',')

  React.useEffect(() => {
    let active = true
    setResults(null)
    setError('')
    void fetchSearchResults(call, { bookId, query, targets, limit: 0, mode }).then(value => {
      if (active) setResults(value)
    }).catch(cause => {
      if (active) setError(`${t('searchFailed')}${t('errorSeparator')}${cause instanceof Error ? cause.message : String(cause)}`)
    })
    return () => { active = false }
  }, [bookId, call, mode, query, t, targetKey])

  return h(Modal, {
    open: true,
    onClose,
    closeLabel: t('close'),
    title: t('searchAllTitle'),
    headless: true,
    className: 'dsh-readpilot-search-all',
  },
  error
    ? h('div', { className: 'dsh-readpilot-search-hint', 'data-error': 'true' }, error)
    : results === null
      ? h('div', { className: 'dsh-readpilot-search-hint' }, t('searching'))
      : h('div', { className: 'dsh-readpilot-search-all-body' },
        h('div', { className: 'dsh-readpilot-search-all-summary' },
          `${results.matches.length} ${t('searchAllCount')}`),
        results.matches.length === 0
          ? h('div', { className: 'dsh-readpilot-search-hint' }, t('searchEmpty'))
          : h('div', { className: 'dsh-readpilot-search-all-list' },
            h(SearchResultGroups, {
              t,
              hits: results.matches,
              onOpen: (hit: SearchHit) => onOpen(hit, results.query),
            })),
        h(SearchHintLines, { t, results, targets }),
        h('div', { className: 'dsh-readpilot-search-all-footer' },
          h('button', { type: 'button', className: 'dsh-readpilot-secondary', onClick: onClose }, t('close')))))
}

export function SearchPanel({
  t,
  open,
  screen,
  call,
  searchInputRef,
  searchQuery,
  setSearchQuery,
  runSearch,
  searchBusy,
  onClose,
  searchError,
  searchResults,
  searchTargets,
  toggleSearchTarget,
  semanticAssist,
  toggleSemanticAssist,
  openSearchHit,
}: SearchPanelProps) {
  const [allOpen, setAllOpen] = React.useState(false)
  const [, forceNav] = React.useState(0)
  React.useEffect(() => subscribeSearchMatchNav(() => forceNav(value => value + 1)), [])
  React.useEffect(() => {
    if (!open) setAllOpen(false)
  }, [open])
  if (!open || screen.kind !== 'book') return null
  const matchNav = searchMatchNav()
  const moreQuery = searchResults?.query ?? searchQuery
  return h('div', { className: 'dsh-readpilot-search-host' },
    h('div', { className: 'dsh-readpilot-search' },
      h('div', { className: 'dsh-readpilot-search-bar' },
        h('input', {
          ref: searchInputRef,
          value: searchQuery,
          placeholder: t('searchPlaceholder'),
          spellCheck: false,
          onChange: (event: any) => setSearchQuery(event.target.value),
          onKeyDown: (event: any) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') {
              event.preventDefault()
              onClose()
              return
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              void runSearch()
            }
          },
        }),
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-primary',
          disabled: searchBusy || !searchQuery.trim(),
          onClick: () => void runSearch(),
        }, searchBusy ? t('searching') : t('search')),
        h(SearchMatchNav, {
          t,
          total: matchNav?.total ?? 0,
          ordinal: matchNav?.ordinal ?? -1,
          onStep: (delta: number) => matchNav?.step(delta),
        }),
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-icon-btn',
          title: t('closeSearch'),
          'aria-label': t('closeSearch'),
          onClick: onClose,
        }, h(Icon, { name: 'close' }))),
      h(SearchTargetFilters, { t, targets: searchTargets, onToggle: toggleSearchTarget, disabled: searchBusy }),
      h('label', { className: 'dsh-readpilot-search-assist' },
        h('input', {
          type: 'checkbox',
          checked: semanticAssist,
          disabled: searchBusy,
          onChange: toggleSemanticAssist,
        }),
        h('span', null, t('searchSemanticAssist')),
        h('span', { className: 'dsh-readpilot-search-assist-hint' }, t('searchSemanticAssistHint'))),
      searchError
        ? h('div', { className: 'dsh-readpilot-search-hint', 'data-error': 'true' }, searchError)
        : searchBusy
          ? h('div', { className: 'dsh-readpilot-search-hint' }, t('searching'))
          : searchResults === null
            ? null
            : h('div', null,
              searchResults.matches.length === 0
                ? h('div', { className: 'dsh-readpilot-search-hint' }, t('searchEmpty'))
                : h(SearchResultGroups, {
                  t,
                  hits: searchResults.matches,
                  onOpen: (hit: SearchHit) => openSearchHit(hit, searchResults.query),
                }),
              searchResults.truncated
                ? h('button', {
                  type: 'button',
                  className: 'dsh-readpilot-secondary dsh-readpilot-search-more',
                  onClick: () => setAllOpen(true),
                }, t('searchMore'))
                : null,
              h(SearchHintLines, { t, results: searchResults, targets: searchTargets }))),
    allOpen
      ? h(SearchAllDialog, {
        t,
        call,
        bookId: screen.detail.book.id,
        query: moreQuery,
        targets: searchTargets,
        mode: semanticAssist ? 'hybrid' : 'literal',
        onOpen: (hit: SearchHit, query: string) => {
          setAllOpen(false)
          openSearchHit(hit, query)
        },
        onClose: () => setAllOpen(false),
      })
      : null)
}
