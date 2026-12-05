import { Modal, React, h } from '../../runtime.ts'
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
  setSearchOpen: StateSetter<boolean>
  searchError: string
  searchResults: SearchResults | null
  searchTargets: SearchTarget[]
  toggleSearchTarget: (target: SearchTarget) => void
  openSearchHit: (hit: SearchHit) => void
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

function scanSummary(t: TextFn, results: SearchResults, targets: SearchTarget[]): string {
  const parts: string[] = []
  if (targets.includes('text') && results.textBooksTotal > 0) {
    parts.push(`${t('searchTargetText')} ${results.textBooksScanned}/${results.textBooksTotal}`)
  }
  if (targets.some(target => target !== 'text') && results.localBooksTotal > 0) {
    parts.push(`${t('searchLocalSources')} ${results.localBooksScanned}/${results.localBooksTotal}`)
  }
  return parts.length > 0 ? `${t('searchTruncated')}（${parts.join('；')}）` : t('searchTruncated')
}

function SearchStatusHints({ t, results, targets }: {
  t: TextFn
  results: SearchResults
  targets: SearchTarget[]
}) {
  return h('div', null,
    results.truncated
      ? h('div', { className: 'dsh-readpilot-search-hint' }, scanSummary(t, results, targets))
      : null,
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
  onOpen: (hit: SearchHit) => void
  onClose: () => void
}

function SearchAllDialog({ t, call, bookId, query, targets, onOpen, onClose }: SearchAllDialogProps) {
  const [results, setResults] = React.useState<SearchResults | null>(null)
  const [error, setError] = React.useState('')
  const targetKey = targets.join(',')

  React.useEffect(() => {
    let active = true
    setResults(null)
    setError('')
    void fetchSearchResults(call, { bookId, query, targets, limit: 0 }).then(value => {
      if (active) setResults(value)
    }).catch(cause => {
      if (active) setError(`${t('searchFailed')}${t('errorSeparator')}${cause instanceof Error ? cause.message : String(cause)}`)
    })
    return () => { active = false }
  }, [bookId, call, query, t, targetKey])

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
            h(SearchResultGroups, { t, hits: results.matches, onOpen })),
        h(SearchStatusHints, { t, results, targets }),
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
  setSearchOpen,
  searchError,
  searchResults,
  searchTargets,
  toggleSearchTarget,
  openSearchHit,
}: SearchPanelProps) {
  const [allOpen, setAllOpen] = React.useState(false)
  React.useEffect(() => {
    if (!open) setAllOpen(false)
  }, [open])
  if (!open || screen.kind !== 'book') return null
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
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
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
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-icon-btn',
          title: t('closeSearch'),
          'aria-label': t('closeSearch'),
          onClick: () => setSearchOpen(false),
        }, '×')),
      h(SearchTargetFilters, { t, targets: searchTargets, onToggle: toggleSearchTarget, disabled: searchBusy }),
      searchError
        ? h('div', { className: 'dsh-readpilot-search-hint', 'data-error': 'true' }, searchError)
        : searchBusy
          ? h('div', { className: 'dsh-readpilot-search-hint' }, t('searching'))
          : searchResults === null
            ? null
            : h('div', null,
              searchResults.matches.length === 0
                ? h('div', { className: 'dsh-readpilot-search-hint' }, t('searchEmpty'))
                : h(SearchResultGroups, { t, hits: searchResults.matches, onOpen: openSearchHit }),
              searchResults.truncated
                ? h('button', {
                  type: 'button',
                  className: 'dsh-readpilot-secondary dsh-readpilot-search-more',
                  onClick: () => setAllOpen(true),
                }, t('searchMore'))
                : null,
              searchResults.truncated
                ? h('div', { className: 'dsh-readpilot-search-hint' },
                  scanSummary(t, searchResults, searchTargets))
                : null,
              searchResults.unreadable
                ? h('div', { className: 'dsh-readpilot-search-hint' }, t('searchUnreadable'))
                : null,
              searchResults.localSkipped > 0
                ? h('div', { className: 'dsh-readpilot-search-hint' }, t('searchLocalSkipped'))
                : null)),
    allOpen
      ? h(SearchAllDialog, {
        t,
        call,
        bookId: screen.detail.book.id,
        query: searchQuery,
        targets: searchTargets,
        onOpen: (hit: SearchHit) => {
          setAllOpen(false)
          openSearchHit(hit)
        },
        onClose: () => setAllOpen(false),
      })
      : null)
}
