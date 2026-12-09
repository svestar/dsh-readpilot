import { React } from '../../runtime.ts'
import { messageOf, noteLayoutKey } from '../../lib/helpers.ts'
import { workspaceLanguageFromRuntime } from '../../lib/workspace-language.ts'
import { useReaderState } from './use-reader-state.ts'
import { useReaderPreferences } from './use-reader-preferences.ts'
import { useReaderCompanion } from './use-reader-companion.ts'
import { useReaderTranslation } from '../translation/use-reader-translation.ts'
import { useReaderView } from './use-reader-view.ts'
import { useReaderSync } from './use-reader-sync.ts'
import { useReaderNotes } from './use-reader-notes.ts'
import { useReaderAgent } from './use-reader-agent.ts'
import { useReaderFind } from './use-reader-find.ts'
import { useReaderComposer } from './use-reader-composer.ts'
import { useCompanionGlobal } from '../companion/use-companion-global.ts'
import { useReaderShortcuts } from './use-reader-shortcuts.ts'
import { usePrivacy } from '../privacy/use-privacy.ts'
import { setMainReaderNavigation } from './navigation-bridge.ts'
import { readLongNotesDisplay, writeLongNotesDisplay } from '../notes/LongNotesDisplaySettings.ts'
import type { LongNotesDisplay } from '../notes/LongNotesDisplaySettings.ts'
import type { OrganizeTab } from '../organize/OrganizeView.ts'
import type { SettingsPartition } from '../settings/SettingsDrawer.ts'
import type { CallRpc, Selection, TextFn } from '../../lib/types.ts'

interface ReaderPanelOptions {
  call: CallRpc
  t: TextFn
  runtime: any
  SessionProvider?: any
  renderSlot?: any
  useResource?: any
}

/** Everything the reader panel view renders, wired once per mount. */
export function useReaderPanel({ call, t, runtime, SessionProvider, renderSlot, useResource }: ReaderPanelOptions) {
  const state = useReaderState({ call, t })
  const privacy = usePrivacy(call, t)
  const { setBusy, setError, setSnapshot, setScreen } = state
  const prefs = useReaderPreferences({ screen: state.screen, t })
  const [selection, setSelection] = React.useState<Selection | null>(null)
  const [helpOpen, setHelpOpen] = React.useState(false)
  const [historyOpen, setHistoryOpen] = React.useState(false)
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [settingsPartition, setSettingsPartition] = React.useState<SettingsPartition>('reader')
  const [longNotesDisplay, setLongNotesDisplay] = React.useState<LongNotesDisplay>(readLongNotesDisplay)
  const [organizeOpen, setOrganizeOpen] = React.useState(false)
  const [organizeTab, setOrganizeTab] = React.useState<OrganizeTab>('marks')

  const companion = useReaderCompanion({
    runtime,
    call,
    t,
    screen: state.screen,
    snapshot: state.snapshot,
    hasProvider: Boolean(SessionProvider),
    hasRenderSlot: Boolean(renderSlot),
    setError: state.setError,
    rememberSession: state.rememberSession,
    forgetSession: state.forgetSession,
  })
  const companionGlobal = useCompanionGlobal({
    call,
    t,
    snapshot: state.snapshot,
    setSnapshot: state.setSnapshot,
  })
  const activeBookId = state.screen.kind === 'book' ? state.screen.detail.book.id : null

  React.useEffect(() => {
    setSettingsOpen(false)
    setOrganizeOpen(false)
  }, [activeBookId])

  React.useEffect(() => {
    writeLongNotesDisplay(longNotesDisplay)
  }, [longNotesDisplay])

  const openSettings = React.useCallback((partition: SettingsPartition) => {
    setSettingsPartition(partition)
    setSettingsOpen(true)
  }, [])
  const closeSettings = React.useCallback(() => setSettingsOpen(false), [])

  const translation = useReaderTranslation({
    call,
    t,
    screen: state.screen,
    selection,
    activeSessionId: companion.activeSessionId,
  })

  const view = useReaderView({    call,
    t,
    runtime,
    screen: state.screen,
    setScreen: state.setScreen,
    setBusy: state.setBusy,
    setError: state.setError,
    refresh: state.refresh,
    prefs,
    selection,
    setSelection,
    setChatOpen: companion.setChatOpen,
    setChatError: companion.setChatError,
    activeSessionId: companion.activeSessionId,
    progressPaused: translation.pending,
  })

  useReaderSync({
    runtime,
    call,
    screen: state.screen,
    selectChapter: view.selectChapter,
    setReadingAnchor: view.setReadingAnchor,
    anchorTokenRef: view.anchorTokenRef,
    progressSkipRef: view.progressSkipRef,
  })

  const translationRevision = React.useMemo(
    () => Object.values(translation.blocks)
      .map(block => `${block.text.length}:${block.loading ? 1 : 0}`)
      .join('|'),
    [translation.blocks],
  )
  const notesLayoutKey = noteLayoutKey(
    view.textPager.page,
    view.textPager.layoutReady,
    `${translation.enabled ? 1 : 0}:${translationRevision}`,
  )
  const notes = useReaderNotes({
    call,
    t,
    screen: state.screen,
    prefs,
    view,
    selection,
    setSelection,
    chatOpen: companion.chatOpen,
    chatTab: companion.chatTab,
    longNotesActive: organizeOpen && organizeTab === 'long',
    panelsActive: settingsOpen,
    messages: companion.messages,
    nativeMode: companion.nativeMode,
    eventSeq: companion.eventSeq,
    noteLayoutKey: notesLayoutKey,
  })

  const receipts = useReaderAgent({
    call,
    screen: state.screen,
    view,
    paged: prefs.effectiveMode === 'paged',
    t,
    setSelection,
    loadNotes: notes.notes.loadNotes,
    refresh: state.refresh,
    openOtherBook: view.openOtherBook,
  })

  const find = useReaderFind({
    call,
    t,
    screen: state.screen,
    view,
    selection,
    setSelection,
    setChatError: companion.setChatError,
    setChatOpen: companion.setChatOpen,
    openOtherBook: view.openOtherBook,
    openLongNote: noteId => {
      companion.setChatOpen(true)
      companion.setChatTab('long')
      void notes.longNotes.open({ id: noteId })
    },
  })

  // 整理态只叠加在阅读画布上；打开时收起搜索与伴读面板里的内容层，避免同一份笔记挂载两次。
  const openOrganize = React.useCallback((tab: OrganizeTab) => {
    find.closeSearch()
    companion.setChatTab('chat')
    setOrganizeTab(tab)
    setOrganizeOpen(true)
  }, [companion.setChatTab, find.closeSearch])
  const closeOrganize = React.useCallback(() => setOrganizeOpen(false), [])

  const composer = useReaderComposer({
    call,
    t,
    screen: state.screen,
    activeBookId: companion.activeBookId,
    snapshot: state.snapshot,
    setSnapshot: state.setSnapshot,
    setError: state.setError,
    selection,
    setSelection,
    annotations: notes.notes.annotations,
    chat: {
      setDraft: companion.setDraft,
      setChatOpen: companion.setChatOpen,
      setChatTab: companion.setChatTab,
      setChatError: companion.setChatError,
      chatInputRef: companion.chatInputRef,
    },
    nativeInputRef: companion.nativeInputRef,
    epubFrameRef: view.epubFrameRef,
  })

  useReaderShortcuts({
    screen: state.screen,
    prefs,
    view,
    selection,
    setSelection,
    searchOpen: find.searchOpen,
    closeSearch: find.closeSearch,
    toggleSearch: find.toggleSearch,
    addBookmark: notes.notes.addBookmark,
    openSettings: () => openSettings('reader'),
    blocked: organizeOpen,
  })

  React.useEffect(() => {
    if (state.screen.kind !== 'book') {
      setMainReaderNavigation(null)
      return
    }
    const bookId = state.screen.detail.book.id
    setMainReaderNavigation({
      bookId,
      jump: target => {
        void view.selectChapter(bookId, target.chapterId, { offset: target.offset, flash: true })
      },
    })
    return () => {
      setMainReaderNavigation(null)
    }
  }, [state.screen, view.selectChapter])

  const configure = React.useCallback(async (path: string) => {
    setBusy(true)
    setError('')
    try {
      const value = await call('configure', { path, locale: workspaceLanguageFromRuntime(runtime) })
      setSnapshot(value)
      setScreen({ kind: 'library' })
    } catch (cause) {
      setError(`${t('configureFailed')}${t('errorSeparator')}${messageOf(cause, t)}`)
    } finally {
      setBusy(false)
    }
  }, [call, runtime, setBusy, setError, setScreen, setSnapshot, t])

  const pickDirectory = React.useCallback(async (setPath: (value: string) => void) => {
    try {
      const directory = await runtime.uiWorkspace.pickDirectory()
      if (directory) setPath(directory)
    } catch (cause) {
      setError(messageOf(cause, t))
    }
  }, [runtime, setError])

  const openSetup = React.useCallback(() => setScreen({ kind: 'setup' }), [setScreen])

  const headerTitle = state.screen.kind === 'book'
    ? state.screen.detail.book.title
    : state.screen.kind === 'unsupported'
      ? state.screen.book.title
      : state.screen.kind === 'setup'
        ? t('setupTitle')
        : state.snapshot?.settings.libraryDir ? t('library') : t('setupTitle')
  const headerSubtitle = state.screen.kind === 'book'
    ? state.screen.content.title
    : state.snapshot?.settings.libraryDir ?? ''

  return {
    ...state,
    prefs,
    selection,
    setSelection,
    companion,
    translation,
    view,
    notes: notes.notes,
    longNotes: notes.longNotes,
    memory: notes.memory,
    role: notes.role,
    receipts,
    find,
    composer,
    helpOpen,
    setHelpOpen,
    historyOpen,
    setHistoryOpen,
    privacy,
    companionGlobal,
    settingsOpen,
    settingsPartition,
    setSettingsPartition,
    openSettings,
    closeSettings,
    longNotesDisplay,
    setLongNotesDisplay,
    organizeOpen,
    organizeTab,
    setOrganizeTab,
    openOrganize,
    closeOrganize,
    configure,
    pickDirectory,
    openSetup,
    headerTitle,
    headerSubtitle,
    SessionProvider,
    renderSlot,
    useResource,
  }
}

export type ReaderPanelModel = ReturnType<typeof useReaderPanel>
