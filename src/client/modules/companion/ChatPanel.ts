import { React, h } from '../../runtime.ts'
import type { StateSetter } from '../../runtime.ts'
import { linkifyPageReferences } from '../reader/page-jump.ts'
import { Icon } from '../common/icons.ts'
import { segmented } from './scope-control.ts'
import type { TextFn } from '../../lib/types.ts'

/** Assistant streaming mutates text on every token; scan at a readable cadence. */
const LINKIFY_DEBOUNCE_MS = 120

interface ChatPanelProps {
  t: TextFn
  chatOpen: boolean
  chatTab: string
  setChatTab: StateSetter<string>
  setChatOpen: StateSetter<boolean>
  notesBody: any
  longNotesBody: any
  memoryBody: any
  roleBody: any
  /** 打开的上下文面板顶部就地开关；胶囊只负责打开面板。 */
  contextControls?: { notes?: any; memory?: any; role?: any }
  sessionBar?: any
  contextBar: any
  chatBody: any
  nativeChat?: any
  onPageJump?: ((page: number) => void) | null
  chatError: string
  chatCompose: any
  chatWidth: number
  minWidth: number
  maxWidth: number
  startResize: (event: any) => void
  moveResize: (event: any) => void
  endResize: (event: any) => void
  resetResize: () => void
  resizeKeyDown: (event: any) => void
}

export function ChatPanel({
  t,
  chatOpen,
  chatTab,
  setChatTab,
  setChatOpen,
  notesBody,
  longNotesBody,
  memoryBody,
  roleBody,
  contextControls,
  sessionBar,
  contextBar,
  chatBody,
  nativeChat,
  onPageJump,
  chatError,
  chatCompose,
  chatWidth,
  minWidth,
  maxWidth,
  startResize,
  moveResize,
  endResize,
  resetResize,
  resizeKeyDown,
}: ChatPanelProps) {
  const panelRef = React.useRef<HTMLElement | null>(null)

  React.useEffect(() => {
    if (!chatOpen || !onPageJump) return
    const panel = panelRef.current
    if (!panel) return
    let timer = 0
    const process = () => {
      timer = 0
      panel.querySelectorAll<HTMLElement>('.dsh-readpilot-chat-body, .dsh-readpilot-native-chat')
        .forEach(root => linkifyPageReferences(root, onPageJump))
    }
    const schedule = () => {
      if (!timer) timer = window.setTimeout(process, LINKIFY_DEBOUNCE_MS)
    }
    const observer = new MutationObserver(schedule)
    observer.observe(panel, { childList: true, subtree: true, characterData: true })
    schedule()
    return () => {
      observer.disconnect()
      if (timer) window.clearTimeout(timer)
    }
  }, [chatOpen, chatTab, onPageJump])

  if (!chatOpen) return null
  // 面板只留对话；笔记、长笔记、记忆与角色从胶囊就地打开成覆盖层，对话不卸载。
  const panelBody = chatTab === 'notes'
    ? notesBody
    : chatTab === 'long'
      ? longNotesBody
      : chatTab === 'memory'
        ? memoryBody
        : chatTab === 'role'
          ? roleBody
          : null
  const notesPanel = chatTab === 'notes' || chatTab === 'long'
  const sheetControl = notesPanel
    ? contextControls?.notes
    : chatTab === 'memory'
      ? contextControls?.memory
      : chatTab === 'role'
        ? contextControls?.role
        : null
  return h('aside', { className: 'dsh-readpilot-chat', ref: panelRef },
    h('div', {
      key: 'resizer',
      className: 'dsh-readpilot-chat-resizer',
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-label': t('resizeChat'),
      'aria-valuemin': minWidth,
      'aria-valuemax': maxWidth,
      'aria-valuenow': chatWidth,
      tabIndex: 0,
      onPointerDown: startResize,
      onPointerMove: moveResize,
      onPointerUp: endResize,
      onPointerCancel: endResize,
      onDoubleClick: resetResize,
      onKeyDown: resizeKeyDown,
    }),
    h('div', { className: 'dsh-readpilot-chat-head' },
      h('span', { className: 'dsh-readpilot-chat-title' }, t('companion')),
      h('div', { className: 'dsh-readpilot-chat-head-actions' },
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-chat-close',
          onClick: () => setChatOpen(false),
        }, t('closeChat')))),
    contextBar,
    h('div', { className: 'dsh-readpilot-chat-main' },
      sessionBar,
      nativeChat
        ? h('div', { className: 'dsh-readpilot-native-chat' }, nativeChat)
        : chatBody,
      chatError ? h('div', { className: 'dsh-readpilot-chat-error' }, chatError) : null,
      nativeChat ? null : chatCompose,
      panelBody
        ? h('div', { className: 'dsh-readpilot-chat-sheet' },
          h('div', { className: 'dsh-readpilot-chat-sheet-head' },
            notesPanel
              ? segmented([
                { value: 'notes', label: t('notes') },
                { value: 'long', label: t('longNotes') },
              ], chatTab, false, value => setChatTab(value))
              : h('span', { className: 'dsh-readpilot-chat-title' }, chatTab === 'memory' ? t('memory') : t('role')),
            h('div', { className: 'dsh-readpilot-chat-sheet-actions' },
              sheetControl,
              h('button', {
                type: 'button',
                className: 'dsh-readpilot-icon-action',
                title: t('close'),
                'aria-label': t('close'),
                onClick: () => setChatTab('chat'),
              }, h(Icon, { name: 'close' })))),
          h('div', { className: 'dsh-readpilot-chat-sheet-body' }, panelBody))
        : null))
}
