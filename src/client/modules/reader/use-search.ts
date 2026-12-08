import { React } from '../../runtime.ts'
import { messageOf } from '../../lib/helpers.ts'
import { readSemanticAssist, saveSemanticAssist } from '../../lib/search-preferences.ts'
import {
  createSearchRequestGate,
  fetchSearchResults,
  toggleSearchTarget as nextSearchTargets,
} from '../notes/search-results.ts'
import type {
  CallRpc,
  Screen,
  SearchHighlight,
  SearchHit,
  SearchResults,
  SearchTarget,
  SelectChapter,
  TextFn,
} from '../../lib/types.ts'

interface SearchOptions {
  call: CallRpc
  screen: Screen
  t: TextFn
  selectChapter: SelectChapter
  openLongNote: (noteId: string) => void
  /** 视觉模式没有可标注的正文 DOM，进入时同时丢弃高亮状态。 */
  visualActive?: boolean
}

export function useSearch({ call, screen, t, selectChapter, openLongNote, visualActive = false }: SearchOptions) {
  const [searchOpen, setSearchOpen] = React.useState(false)
  const [searchQuery, setSearchQuery] = React.useState('')
  const [searchBusy, setSearchBusy] = React.useState(false)
  const [searchResults, setSearchResults] = React.useState<SearchResults | null>(null)
  const [searchError, setSearchError] = React.useState('')
  const [searchTargets, setSearchTargets] = React.useState<SearchTarget[]>(['text'])
  const [semanticAssist, setSemanticAssist] = React.useState(readSemanticAssist())
  const [searchHighlight, setSearchHighlight] = React.useState<SearchHighlight | null>(null)
  const searchInputRef = React.useRef<HTMLInputElement | null>(null)
  const requestGateRef = React.useRef(createSearchRequestGate())

  const openSearchHit = React.useCallback((hit: SearchHit, query: string) => {
    if (screen.kind !== 'book') return
    const bookId = screen.detail.book.id
    if (hit.kind === 'text' || hit.kind === 'annotation') {
      const offset = hit.kind === 'text' ? hit.offset : hit.source.location.offset
      const highlight: SearchHighlight = {
        query,
        chapterId: hit.chapterId,
        ...(offset === undefined ? {} : { offset }),
      }
      setSearchOpen(false)
      void selectChapter(bookId, hit.chapterId, offset === undefined ? { flash: true } : { offset, flash: true })
        .then(opened => {
          if (opened) setSearchHighlight(highlight)
        })
      return
    }
    if (hit.kind === 'note') {
      setSearchHighlight(null)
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
    setSearchHighlight(null)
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
    setSearchHighlight(null)
    try {
      const value = await fetchSearchResults(call, {
        bookId: screen.detail.book.id,
        query,
        targets: searchTargets,
        limit: 30,
        mode: semanticAssist ? 'hybrid' : 'literal',
      })
      if (!gate.isCurrent(request)) return
      setSearchResults(value)
    } catch (cause) {
      if (!gate.isCurrent(request)) return
      setSearchResults({
        query,
        matches: [],
        truncated: false,
        resultCapped: false,
        scanIncomplete: false,
        provider: '',
        mode: 'literal',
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
  }, [call, screen, searchBusy, searchQuery, t, searchTargets, semanticAssist])

  const toggleSemanticAssist = React.useCallback(() => {
    if (searchBusy) return
    requestGateRef.current.invalidate()
    const next = !semanticAssist
    saveSemanticAssist(next)
    setSemanticAssist(next)
    setSearchResults(null)
    setSearchError('')
    setSearchHighlight(null)
  }, [searchBusy, semanticAssist])

  const toggleSearch = React.useCallback(() => {
    if (searchOpen) setSearchHighlight(null)
    setSearchOpen(previous => !previous)
    setSearchError('')
  }, [searchOpen])

  const closeSearch = React.useCallback(() => {
    setSearchOpen(false)
    setSearchHighlight(null)
  }, [])

  const resetSearch = React.useCallback(() => {
    requestGateRef.current.invalidate()
    setSearchOpen(false)
    setSearchQuery('')
    setSearchBusy(false)
    setSearchResults(null)
    setSearchError('')
    setSearchTargets(['text'])
    setSearchHighlight(null)
  }, [])

  const activeChapterId = screen.kind === 'book' ? screen.content.chapterId : ''
  React.useEffect(() => {
    setSearchHighlight(previous => previous && previous.chapterId !== activeChapterId ? null : previous)
  }, [activeChapterId])

  React.useEffect(() => {
    if (visualActive && searchHighlight) setSearchHighlight(null)
  }, [searchHighlight, visualActive])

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
    semanticAssist,
    toggleSemanticAssist,
    searchHighlight,
    searchInputRef,
    toggleSearchTarget,
    openSearchHit,
    runSearch,
    toggleSearch,
    closeSearch,
    resetSearch,
  }
}
