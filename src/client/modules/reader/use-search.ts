import { React } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import {
  createSearchRequestGate,
  fetchSearchResults,
  toggleSearchTarget as nextSearchTargets,
} from '../notes/search-results.ts'
import type { CallRpc, Screen, SearchHit, SearchResults, SearchTarget, SelectChapter, TextFn } from '../../lib/types.ts'

interface SearchOptions {
  call: CallRpc
  screen: Screen
  t: TextFn
  selectChapter: SelectChapter
  openLongNote: (noteId: string) => void
}

export function useSearch({ call, screen, t, selectChapter, openLongNote }: SearchOptions) {
  const [searchOpen, setSearchOpen] = React.useState(false)
  const [searchQuery, setSearchQuery] = React.useState('')
  const [searchBusy, setSearchBusy] = React.useState(false)
  const [searchResults, setSearchResults] = React.useState<SearchResults | null>(null)
  const [searchError, setSearchError] = React.useState('')
  const [searchTargets, setSearchTargets] = React.useState<SearchTarget[]>(['text'])
  const searchInputRef = React.useRef<HTMLInputElement | null>(null)
  const requestGateRef = React.useRef(createSearchRequestGate())

  const openSearchHit = React.useCallback((hit: SearchHit) => {
    if (screen.kind !== 'book') return
    const bookId = screen.detail.book.id
    if (hit.kind === 'text') {
      setSearchOpen(false)
      void selectChapter(bookId, hit.chapterId, { offset: hit.offset })
      return
    }
    if (hit.kind === 'annotation') {
      setSearchOpen(false)
      const offset = hit.source.location.offset
      void selectChapter(bookId, hit.chapterId, offset === undefined ? undefined : { offset })
      return
    }
    if (hit.kind === 'note') {
      setSearchOpen(false)
      openLongNote(hit.noteId)
    }
  }, [screen, selectChapter, openLongNote])

  const toggleSearchTarget = React.useCallback((target: SearchTarget) => {
    if (searchBusy) return
    requestGateRef.current.invalidate()
    setSearchTargets(previous => nextSearchTargets(previous, target))
    setSearchResults(null)
    setSearchError('')
  }, [searchBusy])

  const runSearch = React.useCallback(async () => {
    if (screen.kind !== 'book' || searchBusy) return
    const query = searchQuery.trim()
    if (!query) return
    const gate = requestGateRef.current
    const request = gate.begin()
    setSearchBusy(true)
    setSearchError('')
    setSearchResults(null)
    try {
      const value = await fetchSearchResults(call, {
        bookId: screen.detail.book.id,
        query,
        targets: searchTargets,
        limit: 30,
      })
      if (!gate.isCurrent(request)) return
      setSearchResults(value)
    } catch (cause) {
      if (!gate.isCurrent(request)) return
      setSearchResults({
        matches: [],
        truncated: false,
        resultCapped: false,
        scanIncomplete: false,
        textBooksScanned: 0,
        textBooksTotal: 0,
        localBooksScanned: 0,
        localBooksTotal: 0,
        unreadable: false,
        localTruncated: false,
        localSkipped: 0,
      })
      setSearchError(`${t('searchFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
    } finally {
      if (gate.isCurrent(request)) setSearchBusy(false)
    }
  }, [call, screen, searchBusy, searchQuery, t, searchTargets])

  const toggleSearch = React.useCallback(() => {
    setSearchOpen(previous => !previous)
    setSearchError('')
  }, [])

  const resetSearch = React.useCallback(() => {
    requestGateRef.current.invalidate()
    setSearchOpen(false)
    setSearchQuery('')
    setSearchBusy(false)
    setSearchResults(null)
    setSearchError('')
    setSearchTargets(['text'])
  }, [])

  React.useEffect(() => {
    if (!searchOpen) return
    const frame = requestAnimationFrame(() => searchInputRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [searchOpen])

  return {
    searchOpen,
    setSearchOpen,
    searchQuery,
    setSearchQuery,
    searchBusy,
    searchResults,
    searchError,
    searchTargets,
    searchInputRef,
    toggleSearchTarget,
    openSearchHit,
    runSearch,
    toggleSearch,
    resetSearch,
  }
}
