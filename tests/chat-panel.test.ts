import test from 'node:test'
import assert from 'node:assert/strict'
import { ChatPanel } from '../src/client/modules/companion/ChatPanel.ts'
import { bindFakeRuntime, collectText, findAll } from './support/vdom.ts'

const t = (key: string) => key

function renderPanel(chatTab: string, calls: any, contextScopes?: { notes?: any; memory?: any; role?: any }) {
  bindFakeRuntime()
  return ChatPanel({
    t,
    chatOpen: true,
    chatTab,
    setChatTab: value => { calls.tab = value },
    setChatOpen: value => { calls.closed = value },
    notesBody: 'NOTES',
    longNotesBody: 'LONG',
    memoryBody: 'MEMORY',
    roleBody: 'ROLE',
    contextScopes,
    sessionBar: null,
    contextBar: null,
    chatBody: 'CHAT',
    chatError: '',
    chatCompose: 'COMPOSE',
    chatWidth: 420,
    minWidth: 360,
    maxWidth: 600,
    startResize: () => {},
    moveResize: () => {},
    endResize: () => {},
    resetResize: () => {},
    resizeKeyDown: () => {},
  })
}

test('chat_panel_keeps_conversation_and_opens_panel_sheet', () => {
  const calls: any = {}
  const chat = renderPanel('chat', calls)
  assert.equal(findAll(chat, node => node.props?.className === 'dsh-readpilot-chat-tabs').length, 0)
  assert.equal(findAll(chat, node => node.props?.className === 'dsh-readpilot-chat-sheet').length, 0)
  assert.match(collectText(chat), /CHAT/)

  const sheet = renderPanel('memory', calls)
  const overlay = findAll(sheet, node => node.props?.className === 'dsh-readpilot-chat-sheet')[0]
  assert.ok(overlay)
  assert.match(collectText(overlay), /MEMORY/)
  const close = findAll(overlay, node => node.type === 'button' && node.props['aria-label'] === 'close')[0]
  close.props.onClick()
  assert.equal(calls.tab, 'chat')
})

test('chat_panel_notes_sheet_switches_between_marks_and_long_notes', () => {
  const calls: any = {}
  const sheet = renderPanel('notes', calls)
  const overlay = findAll(sheet, node => node.props?.className === 'dsh-readpilot-chat-sheet')[0]
  assert.match(collectText(overlay), /NOTES/)
  const segments = findAll(overlay, node => node.props?.className === 'dsh-readpilot-segment')
  assert.deepEqual(segments.map(node => collectText(node)), ['notes', 'longNotes'])
  segments[1].props.onClick()
  assert.equal(calls.tab, 'long')
})

test('chat_panel_shows_context_scope_for_the_open_panel', () => {
  const calls: any = {}
  const scopes = { notes: 'NOTES-SCOPE', memory: 'MEMORY-SCOPE', role: 'ROLE-SCOPE' }
  const memory = findAll(renderPanel('memory', calls, scopes), node => node.props?.className === 'dsh-readpilot-chat-sheet')[0]
  assert.match(collectText(memory), /MEMORY-SCOPE/)
  assert.doesNotMatch(collectText(memory), /ROLE-SCOPE/)

  const long = findAll(renderPanel('long', calls, scopes), node => node.props?.className === 'dsh-readpilot-chat-sheet')[0]
  assert.match(collectText(long), /NOTES-SCOPE/)

  assert.doesNotMatch(collectText(renderPanel('chat', calls, scopes)), /SCOPE/, '对话页不显示任何上下文配置')
})
