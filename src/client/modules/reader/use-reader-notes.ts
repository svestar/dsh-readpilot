import { useLongNotes } from '../notes/use-long-notes.ts'
import { useBackgroundGate } from '../companion/background-gate.ts'
import { useMemory } from '../companion/use-memory.ts'
import { useRole } from '../companion/use-role.ts'
import { useNotes } from '../notes/use-notes.ts'
import type { ReaderView } from './use-reader-view.ts'
import type { ReaderPreferences } from './use-reader-preferences.ts'
import type { CallRpc, ChatMessage, Screen, Selection, TextFn } from '../../lib/types.ts'
import type { StateSetter } from '../../runtime.ts'

interface ReaderNotesOptions {
  call: CallRpc
  t: TextFn
  screen: Screen
  prefs: ReaderPreferences
  view: ReaderView
  selection: Selection | null
  setSelection: StateSetter<Selection | null>
  chatOpen: boolean
  chatTab: string
  /** 整理态的长笔记页签打开时同样轮询与读取草稿。 */
  longNotesActive?: boolean
  /** 设置抽屉打开时加载记忆与角色状态，供「伴读」分区读写。 */
  panelsActive?: boolean
  messages: ChatMessage[]
  nativeMode: boolean
  eventSeq: number
  noteLayoutKey?: string
}

/** Annotations, long notes and memory state for the current book. */
export function useReaderNotes({
  call,
  t,
  screen,
  prefs,
  view,
  selection,
  setSelection,
  chatOpen,
  chatTab,
  longNotesActive = false,
  panelsActive = false,
  messages,
  nativeMode,
  eventSeq,
  noteLayoutKey,
}: ReaderNotesOptions) {
  const activeBookId = screen.kind === 'book' ? screen.detail.book.id : null
  const lastMessage = messages[messages.length - 1]
  const chatVersion = nativeMode
    ? `native:${eventSeq}`
    : `${messages.length}:${lastMessage?.key ?? ''}:${lastMessage?.text.length ?? 0}`

  // 草稿、长笔记、记忆与角色状态都只喂面板：首屏渲染完成且面板可见后才轮询。
  const gate = useBackgroundGate(activeBookId)

  const longNotes = useLongNotes({
    call,
    t,
    activeBookId,
    notesTabActive: (chatTab === 'long' || longNotesActive) && gate,
    draftWatch: (chatOpen || longNotesActive) && gate,
    chatVersion,
  })
  const memory = useMemory({ call, t, activeBookId, active: (chatOpen || panelsActive) && gate })
  const role = useRole({ call, t, activeBookId, active: (chatOpen || panelsActive) && gate })

  const notes = useNotes({
    call,
    t,
    screen,
    activeBookId,
    activeChapterId: view.activeChapterId,
    visual: view.visual,
    pageView: view.pageView,
    pageViews: view.pageViews,
    palette: prefs.palette,
    fontSize: prefs.fontSize,
    paged: prefs.effectiveMode === 'paged',
    layout: prefs.pageLayout,
    contentRef: view.contentRef,
    epubFrameRef: view.epubFrameRef,
    epubReady: view.epubReady,
    selection,
    setSelection,
    selectChapter: view.selectChapter,
    layoutKey: noteLayoutKey,
  })

  return { longNotes, memory, role, notes, activeBookId }
}
