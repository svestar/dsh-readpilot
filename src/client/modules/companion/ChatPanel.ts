import { React, h } from '../../runtime.ts'
import type { StateSetter } from '../../runtime.ts'
import { linkifyPageReferences } from '../reader/page-jump.ts'
import type { CompanionFeatureSummary, TextFn } from '../../lib/types.ts'
import { roleSourceLabel } from './role-source.ts'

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
  sessionBar?: any
  chatBody: any
  nativeChat?: any
  featureSummary: CompanionFeatureSummary
  onOpenSettings: () => void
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
  sessionBar,
  chatBody,
  nativeChat,
  featureSummary,
  onOpenSettings,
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
  const summary = [
    {
      key: 'notes',
      label: t('notes'),
      text: featureSummary.notes === undefined
        ? '…'
        : featureSummary.notes ? t('memoryEffectiveOn') : t('memoryEffectiveOff'),
      state: featureSummary.notes,
    },
    {
      key: 'memory',
      label: t('memory'),
      text: featureSummary.memory === undefined
        ? '…'
        : featureSummary.memory === 'on'
          ? t('memoryEffectiveOn')
          : featureSummary.memory === 'reader'
            ? t('memoryEffectiveReader')
            : t('memoryEffectiveOff'),
      state: featureSummary.memory === 'on' || featureSummary.memory === 'reader',
    },
    {
      key: 'role',
      label: t('role'),
      text: featureSummary.role ? roleSourceLabel(t, featureSummary.role) : '…',
      state: featureSummary.role ? featureSummary.role !== 'default' : undefined,
    },
  ]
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
      h('div', { className: 'dsh-readpilot-chat-tabs', role: 'tablist' },
        h('button', {
          type: 'button',
          role: 'tab',
          className: 'dsh-readpilot-chat-tab',
          'data-active': chatTab === 'chat' ? 'true' : 'false',
          'aria-selected': chatTab === 'chat',
          onClick: () => setChatTab('chat'),
        }, t('companion')),
        h('button', {
          type: 'button',
          role: 'tab',
          className: 'dsh-readpilot-chat-tab',
          'data-active': chatTab === 'notes' ? 'true' : 'false',
          'aria-selected': chatTab === 'notes',
          onClick: () => setChatTab('notes'),
        }, t('notes')),
        h('button', {
          type: 'button',
          role: 'tab',
          className: 'dsh-readpilot-chat-tab',
          'data-active': chatTab === 'long' ? 'true' : 'false',
          'aria-selected': chatTab === 'long',
          onClick: () => setChatTab('long'),
        }, t('longNotes')),
        h('button', {
          type: 'button',
          role: 'tab',
          className: 'dsh-readpilot-chat-tab',
          'data-active': chatTab === 'memory' ? 'true' : 'false',
          'aria-selected': chatTab === 'memory',
          onClick: () => setChatTab('memory'),
        }, t('memory')),
        h('button', {
          type: 'button',
          role: 'tab',
          className: 'dsh-readpilot-chat-tab',
          'data-active': chatTab === 'role' ? 'true' : 'false',
          'aria-selected': chatTab === 'role',
          onClick: () => setChatTab('role'),
        }, t('role'))),
      h('div', { className: 'dsh-readpilot-chat-head-actions' },
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-icon-action',
          title: t('companionSettingsOpen'),
          'aria-label': t('companionSettingsOpen'),
          onClick: onOpenSettings,
        }, '⚙'),
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-chat-close',
          onClick: () => setChatOpen(false),
        }, t('closeChat')))),
    h('div', { className: 'dsh-readpilot-chat-summary' },
      summary.map(item => h('button', {
        key: item.key,
        type: 'button',
        className: 'dsh-readpilot-chat-summary-chip',
        'data-state': item.state ? 'on' : 'off',
        title: t('companionSettingsOpen'),
        onClick: onOpenSettings,
      }, `${item.label} ${item.text}`))),
    chatTab === 'chat' ? sessionBar : null,
    chatTab === 'notes'
      ? notesBody
      : chatTab === 'long'
        ? longNotesBody
        : chatTab === 'memory'
          ? memoryBody
          : chatTab === 'role'
            ? roleBody
            : nativeChat
              ? h('div', { className: 'dsh-readpilot-native-chat' }, nativeChat)
              : chatBody,
    chatTab === 'chat' && chatError
      ? h('div', { className: 'dsh-readpilot-chat-error' }, chatError)
      : null,
    chatTab === 'chat' && !nativeChat ? chatCompose : null)
}
