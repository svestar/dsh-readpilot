import { h } from '../../runtime.ts'
import { Toc } from './Toc.ts'
import { ReaderBodyView } from './ReaderBodyView.ts'
import { ActionDrawer } from './ActionDrawer.ts'
import { ChatPanel } from '../companion/ChatPanel.ts'
import { ChatBody, ChatCompose } from '../companion/ChatContent.ts'
import { ConversationContext } from '../companion/ConversationContext.ts'
import type { CompanionPanel } from '../companion/ConversationContext.ts'
import { CompanionSessions } from '../companion/CompanionSessions.ts'
import { MemoryPanel } from '../companion/MemoryPanel.ts'
import { RolePanel } from '../companion/RolePanel.ts'
import { CompanionSettings } from '../companion/CompanionSettings.ts'
import { LongNotes } from '../notes/LongNotesView.ts'
import { NotesBody } from '../notes/NotesBodyView.ts'
import { Library } from '../library/LibraryView.ts'
import { OrganizeView } from '../organize/OrganizeView.ts'
import type { ReaderPanelModel } from './use-reader-panel.ts'
import type { ClientBook, Note, TextFn } from '../../lib/types.ts'

interface ReaderBookProps {
  t: TextFn
  model: ReaderPanelModel
  NativeChatBoundary: any
}

/** Three-column book layout: TOC, reader body and the companion panel. */

/**
 * Below 760px the TOC is a floating drawer over the page, so picking a chapter
 * has to dismiss it or it keeps covering the text the user just navigated to.
 */
const NARROW_TOC_QUERY = '(max-width:760px)'

function isNarrowToc(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(NARROW_TOC_QUERY).matches
}
export function ReaderBookView({ t, model, NativeChatBoundary }: ReaderBookProps) {
  const screen = model.screen
  if (screen.kind !== 'book') return null
  const { prefs, view, notes, companion, composer, longNotes, memory, role } = model

  const chatBody = h(ChatBody, {
    t,
    workspaceId: companion.workspaceId,
    hasMore: companion.hasMore,
    loadingEarlier: companion.loadingEarlier,
    loadEarlier: companion.loadEarlier,
    messages: companion.messages,
    sending: companion.sending,
    running: companion.running,
    chatBodyRef: companion.chatBodyRef,
  })
  const chatCompose = h(ChatCompose, {
    t,
    workspaceId: companion.workspaceId,
    draft: companion.draft,
    setDraft: companion.setDraft,
    sending: companion.sending,
    send: companion.send,
    chatInputRef: companion.chatInputRef,
  })
  const fallbackChat = h('div', { className: 'dsh-readpilot-chat-fallback' },
    chatBody,
    companion.chatError ? h('div', { className: 'dsh-readpilot-chat-error' }, companion.chatError) : null,
    chatCompose)

  const companionReference = companion.chatBinding?.reference
  const nativeChat = companionReference && model.SessionProvider && model.renderSlot
    ? h(NativeChatBoundary, { fallback: fallbackChat, onError: companion.handleNativeFallback },
      h(model.SessionProvider, { session: companionReference },
        model.renderSlot('dsh-readpilot.companion', {
          onReady: companion.handleNativeReady,
          onFallback: companion.handleNativeFallback,
          fallback: fallbackChat,
        })))
    : null

  const notesBody = h(NotesBody, {
    t,
    notesError: notes.notesError,
    notesLoading: notes.notesLoading,
    annotations: notes.annotations,
    bookmarks: notes.bookmarks,
    screen,
    openNote: notes.openNote,
    noteDeletingId: notes.noteDeletingId,
    deleteNote: notes.deleteNote,
  })
  const longNotesBody = h(LongNotes, {
    t,
    state: longNotes,
    useResource: model.useResource,
  })
  // 整理态里的批注条目点击后回到阅读态再跳转；书库卡片同理，打开后直接回到阅读。
  const organizeMarksBody = h(NotesBody, {
    t,
    notesError: notes.notesError,
    notesLoading: notes.notesLoading,
    annotations: notes.annotations,
    bookmarks: notes.bookmarks,
    screen,
    openNote: (note: Note) => {
      model.closeOrganize()
      notes.openNote(note)
    },
    noteDeletingId: notes.noteDeletingId,
    deleteNote: notes.deleteNote,
  })
  const organizeLibraryBody = model.snapshot
    ? h(Library, {
      t,
      snapshot: model.snapshot,
      busy: model.busy,
      onOpen: (book: ClientBook) => {
        model.closeOrganize()
        void view.openBook(book)
      },
      onRefresh: model.refresh,
      onSetTags: model.setBookTags,
      onSetStatus: model.setBookStatus,
      onSetRating: model.setBookRating,
      onDeleteDuplicate: model.deleteDuplicate,
    })
    : null
  const memoryBody = h(MemoryPanel, {
    t,
    status: memory.status,
    loading: memory.loading,
    error: memory.error,
    busy: memory.busy,
    onRefresh: memory.refresh,
    onSave: memory.saveCard,
    onRestoreHistory: memory.restoreHistory,
    onRemoveHistory: memory.removeHistory,
    onClearHistory: memory.clearHistory,
    onUndo: memory.undo,
    onClear: memory.clear,
  })
  const roleBody = h(RolePanel, {
    t,
    status: role.status,
    loading: role.loading,
    error: role.error,
    busy: role.busy,
    onRefresh: role.refresh,
    onSave: role.saveCard,
    onRestoreHistory: role.restoreHistory,
    onRemoveHistory: role.removeHistory,
    onClearHistory: role.clearHistory,
    onUndo: role.undo,
    onClear: role.clear,
  })

  const sessionBar = h(CompanionSessions, {
    t,
    bookId: screen.detail.book.id,
    currentSessionId: companion.activeSessionId,
    currentTitle: companion.currentSessionTitle,
    sessions: companion.conversations,
    loading: companion.conversationsLoading,
    error: companion.conversationsError,
    busy: companion.bindingBusy,
    onRefresh: () => companion.refreshConversations(screen.detail.book.id),
    onCreate: companion.createConversation,
    onSelect: companion.selectConversation,
  })

  const contextBar = h(ConversationContext, {
    t,
    summary: {
      notes: composer.noteContext.enabled,
      memory: memory.status
        ? (memory.status.active ? (memory.status.bookActive ? 'on' : 'reader') : 'off')
        : undefined,
      role: role.status?.effectiveSource,
    },
    noteContext: composer.noteContext,
    memory,
    role,
    onOpen: (panel: CompanionPanel) => companion.setChatTab(panel),
    onOpenSettings: () => model.setCompanionSettingsOpen(true),
  })

  const chatPanel = h(ChatPanel, {
    t,
    chatOpen: companion.chatOpen,
    chatTab: companion.chatTab,
    setChatTab: companion.setChatTab,
    setChatOpen: companion.setChatOpen,
    notesBody,
    longNotesBody,
    memoryBody,
    roleBody,
    sessionBar,
    contextBar,
    chatBody,
    nativeChat,
    onPageJump: prefs.format === 'pdf' ? view.jumpToPage : null,
    chatError: companion.chatError,
    chatCompose,
    chatWidth: companion.chatWidth,
    minWidth: 360,
    maxWidth: companion.maxWidth,
    startResize: companion.startResize,
    moveResize: companion.moveResize,
    endResize: companion.endResize,
    resetResize: companion.resetResize,
    resizeKeyDown: companion.resizeKeyDown,
  })

  return h('div', {
    className: 'dsh-readpilot-book',
    'data-toc': prefs.tocOpen ? 'true' : 'false',
    'data-chat': companion.chatOpen ? 'true' : 'false',
    style: { '--dsh-readpilot-chat-width': `${companion.chatWidth}px` },
  },
  prefs.tocOpen ? h(Toc, {
    t,
    detail: screen.detail,
    activeChapter: screen.content.chapterId,
    activePage: view.pdfVisualPage,
    scanOnly: prefs.scanOnly,
    pageJump: prefs.supportedFormat === 'pdf' && !prefs.reflowMode,
    onSelect: (chapterId: string) => {
      void view.selectChapter(screen.detail.book.id, chapterId)
      if (isNarrowToc()) prefs.setTocOpen(false)
    },
    onPageSelect: (page: number) => {
      void view.goPdfPage(page)
      if (isNarrowToc()) prefs.setTocOpen(false)
    },
  }) : null,
  h(ReaderBodyView, {
    t,
    model,
    onHistory: () => {
      model.setHistoryOpen(true)
      void model.receipts.refresh()
    },
  }),
  companion.chatOpen
    ? h('button', {
      type: 'button',
      className: 'dsh-readpilot-chat-backdrop',
      'aria-label': t('closeChat'),
      onClick: () => companion.setChatOpen(false),
    })
    : null,
  chatPanel,
  model.historyOpen
    ? h(ActionDrawer, {
      t,
      receipts: model.receipts.receipts,
      busyId: model.receipts.busyId,
      sessions: companion.conversations,
      onUndo: model.receipts.undo,
      onRefresh: model.receipts.refresh,
      onClose: () => model.setHistoryOpen(false),
    })
    : null,
  companion.chatOpen && model.companionSettingsOpen
    ? h(CompanionSettings, {
      t,
      bookTitle: screen.detail.book.title,
      noteContext: composer.noteContext,
      autoApply: composer.autoApply,
      memory,
      role,
      onOpenTab: (tab: 'long' | 'memory' | 'role') => {
        companion.setChatTab(tab)
        model.setCompanionSettingsOpen(false)
      },
      onClose: () => model.setCompanionSettingsOpen(false),
    })
    : null,
  model.organizeOpen
    ? h(OrganizeView, {
      t,
      tab: model.organizeTab,
      onTab: model.setOrganizeTab,
      onClose: model.closeOrganize,
      marksBody: organizeMarksBody,
      longNotesBody,
      libraryBody: organizeLibraryBody,
    })
    : null)
}
