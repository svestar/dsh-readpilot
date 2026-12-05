import { React } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import { fetchSearchResults, SEARCH_TARGETS } from '../notes/search-results.ts'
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
    setSearchTargets(previous => {
      if (previous.includes(target)) {
        return previous.length === 1 ? previous : previous.filter(item => item !== target)
      }
      return SEARCH_TARGETS.filter(item => item === target || previous.includes(item))
    })
    setSearchResults(null)
  }, [])

  const runSearch = React.useCallback(async () => {
    if (screen.kind !== 'book' || searchBusy) return
    const query = searchQuery.trim()
    if (!query) return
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
      setSearchResults(value)
    } catch (cause) {
      setSearchResults({
        matches: [],
        truncated: false,
        booksScanned: 0,
        booksTotal: 0,
        unreadable: false,
        localTruncated: false,
        localSkipped: 0,
      })
      setSearchError(`${t('searchFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
    } finally {
      setSearchBusy(false)
    }
  }, [call, screen, searchBusy, searchQuery, t, searchTargets])

  const toggleSearch = React.useCallback(() => {
    setSearchOpen(previous => !previous)
    setSearchError('')
  }, [])

  const resetSearch = React.useCallback(() => {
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
