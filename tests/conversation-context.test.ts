import test from 'node:test'
import assert from 'node:assert/strict'
import { ChatPanel } from '../src/client/modules/companion/ChatPanel.ts'
import { ChatCompose } from '../src/client/modules/companion/ChatContent.ts'
import { ConversationContext } from '../src/client/modules/companion/ConversationContext.ts'
import { QuoteCard } from '../src/client/modules/companion/ConversationQuote.ts'
import {
  attachQuote,
  clearQuote,
  currentQuote,
  quotePrompt,
  subscribeQuote,
} from '../src/client/modules/companion/conversation-quote.ts'
import { useReaderComposer } from '../src/client/modules/reader/use-reader-composer.ts'
import { bindFakeRuntime, collectText, findAll } from './support/vdom.ts'
import type { MemoryView } from '../src/client/modules/companion/MemoryPanel.ts'
import type { MemoryState } from '../src/client/modules/companion/use-memory.ts'
import type { RoleControlState } from '../src/client/modules/companion/use-role.ts'
import type { RoleState } from '../src/shared/contracts/role.ts'

const globalAny = globalThis as any
globalAny.window = { getSelection: () => ({ removeAllRanges() {} }) }
globalAny.requestAnimationFrame = (callback: () => void) => { callback(); return 0 }

const t = (key: string) => key

/** 胶囊只读 `summary` 与 setter，状态对象只需非空即可放开开关。 */
function memoryControl(calls: any, overrides: Partial<MemoryState> = {}): MemoryState {
  return {
    status: { active: true, bookActive: true } as MemoryView,
    loading: false,
    error: '',
    busy: false,
    refresh: async () => {},
    setMode: async value => { calls.memoryMode = value },
    setBookState: async value => { calls.memoryBook = value },
    saveCard: async () => {},
    restoreHistory: async () => {},
    removeHistory: async () => {},
    clearHistory: async () => {},
    undo: async () => {},
    clear: async () => {},
    ...overrides,
  }
}

function roleControl(calls: any, overrides: Partial<RoleControlState> = {}): RoleControlState {
  calls.roleLog ??= []
  return {
    status: { effectiveSource: 'book', bookText: '本书角色', globalText: '全局角色' } as RoleState,
    loading: false,
    error: '',
    busy: false,
    refresh: async () => {},
    rememberSource: source => { calls.remembered = source },
    rememberedSource: () => calls.remembered ?? null,
    setEnabled: async value => { calls.roleEnabled = value; calls.roleLog.push(`enabled:${value}`) },
    setBookEnabled: async value => { calls.roleBook = value; calls.roleLog.push(`book:${value}`) },
    saveCard: async () => {},
    restoreHistory: async () => {},
    removeHistory: async () => {},
    clearHistory: async () => {},
    undo: async () => {},
    clear: async () => {},
    ...overrides,
  }
}

function renderContext(calls: any, summary: any, roleOverrides: Partial<RoleControlState> = {}) {
  bindFakeRuntime()
  return ConversationContext({
    t,
    summary,
    noteContext: {
      enabled: summary.notes === true,
      busy: false,
      global: false,
      state: 'inherit',
      setGlobal: async () => {},
      setBookState: async value => { calls.notesBook = value },
    },
    memory: memoryControl(calls),
    role: roleControl(calls, roleOverrides),
    onOpen: panel => { calls.panel = panel },
    onOpenSettings: () => { calls.settings = true },
  })
}

const chipsOf = (view: any) => findAll(view, node => node.props?.className === 'dsh-readpilot-chat-summary-chip')
const openButtonsOf = (view: any) => findAll(view, node => node.props?.className === 'dsh-readpilot-context-open')
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

test('context_capsules_toggle_notes_memory_and_role_in_place', async () => {
  const calls: any = {}
  const view = renderContext(calls, { notes: false, memory: 'on', role: 'book' })
  const chips = chipsOf(view)
  assert.equal(chips.length, 3)
  assert.ok(chips.every(node => node.type === 'button'))
  assert.deepEqual(chips.map(node => node.props['aria-pressed']), [false, true, true])

  chips[0].props.onClick()
  assert.equal(calls.notesBook, 'on')
  chips[1].props.onClick()
  chips[2].props.onClick()
  await settle()
  assert.equal(calls.memoryMode, 'off')
  assert.equal(calls.memoryBook, 'off')
  assert.equal(calls.roleBook, false)
  assert.equal(calls.roleEnabled, false)

  const off = renderContext(calls, { notes: true, memory: 'off', role: 'default' })
  const offChips = chipsOf(off)
  offChips[0].props.onClick()
  assert.equal(calls.notesBook, 'off')
  offChips[1].props.onClick()
  offChips[2].props.onClick()
  await settle()
  assert.equal(calls.memoryMode, 'on')
  assert.equal(calls.memoryBook, 'inherit')
  assert.equal(calls.roleBook, true)
})

test('memory_capsule_turning_on_restores_full_context_after_full_off', async () => {
  const calls: any = {}
  const off = renderContext(calls, { notes: false, memory: 'off', role: 'default' })
  chipsOf(off)[1].props.onClick()
  await settle()
  assert.equal(calls.memoryMode, 'on')
  assert.equal(calls.memoryBook, 'inherit', '开启必须把本书卡拉回跟随全局，否则只剩读者卡')
})

test('role_capsule_turning_on_restores_the_source_it_closed_from', async () => {
  const calls: any = {}
  const on = renderContext(calls, { notes: false, memory: 'off', role: 'book' })
  chipsOf(on)[2].props.onClick()
  await settle()
  assert.deepEqual(calls.roleLog, ['book:false', 'enabled:false'])

  const off = renderContext(calls, { notes: false, memory: 'off', role: 'default' }, {
    status: { effectiveSource: 'default', bookText: '本书角色', globalText: '全局角色' } as RoleState,
  })
  chipsOf(off)[2].props.onClick()
  await settle()
  assert.deepEqual(calls.roleLog.slice(2), ['book:true'], '关闭前是本书生效，重新开启只恢复本书来源')
})

test('role_capsule_turning_on_falls_back_to_a_card_with_content', async () => {
  const calls: any = { remembered: 'global' }
  const off = renderContext(calls, { notes: false, memory: 'off', role: 'default' }, {
    status: { effectiveSource: 'default', bookText: '本书角色', globalText: '' } as RoleState,
  })
  chipsOf(off)[2].props.onClick()
  await settle()
  assert.equal(calls.roleBook, true, '全局卡为空时必须改用有内容的本书卡，不能点了没反应')
})

test('role_capsule_turning_on_prefers_the_book_card_without_history', async () => {
  const calls: any = {}
  const off = renderContext(calls, { notes: false, memory: 'off', role: 'default' }, {
    status: { effectiveSource: 'default', bookText: '本书角色', globalText: '全局角色' } as RoleState,
  })
  chipsOf(off)[2].props.onClick()
  await settle()
  assert.equal(calls.roleBook, true, '没有历史记录时优先恢复本书卡')
})

test('role_capsule_is_locked_when_both_cards_are_empty', () => {
  const calls: any = {}
  const view = renderContext(calls, { notes: false, memory: 'off', role: 'default' }, {
    status: { effectiveSource: 'default', bookText: '   ', globalText: '' } as RoleState,
  })
  const chip = chipsOf(view)[2]
  assert.equal(chip.props.disabled, true, '两卡都为空时开关必须禁用，不能点了没反应')
  assert.equal(chip.props.title, 'roleCapsuleUnsetHint')
  assert.match(collectText(chip), /roleCapsuleUnset/)
  assert.doesNotMatch(collectText(chip), /roleSourceDefault/)
  const open = openButtonsOf(view)[2]
  assert.equal(open.props.disabled, undefined, '箭头必须保持可用，才能去写卡')
  open.props.onClick()
  assert.equal(calls.panel, 'role')
})

test('role_capsule_stays_enabled_when_a_card_has_content', () => {
  const calls: any = {}
  const view = renderContext(calls, { notes: false, memory: 'off', role: 'default' }, {
    status: { effectiveSource: 'default', bookText: '', globalText: '全局角色' } as RoleState,
  })
  const chip = chipsOf(view)[2]
  assert.equal(chip.props.disabled, false, '有内容的卡仍要能就地开关')
  assert.equal(chip.props.title, undefined)
  assert.match(collectText(chip), /roleSourceDefault/)
})

test('context_capsules_open_their_own_panel', () => {
  const calls: any = {}
  const view = renderContext(calls, { notes: false, memory: 'reader', role: 'global' })
  const opened: string[] = []
  const buttons = openButtonsOf(view)
  assert.equal(buttons.length, 3)
  assert.deepEqual(buttons.map(node => node.props['aria-label']), ['contextOpenNotes', 'contextOpenMemory', 'contextOpenRole'])
  assert.ok(buttons.every(node => collectText(node).includes('contextOpen')), '入口要写出“打开”，不能只留一颗箭头')
  buttons.forEach(node => {
    const label = node.props['aria-label']
    node.props.onClick()
    opened.push(label)
  })
  assert.deepEqual(opened, ['contextOpenNotes', 'contextOpenMemory', 'contextOpenRole'])
  assert.match(collectText(view), /memoryEffectiveReader/)
  assert.match(collectText(view), /roleSourceGlobal/)
})

test('context_capsules_stay_disabled_until_state_loads', () => {
  const calls: any = {}
  const view = renderContext(calls, { notes: false, memory: undefined, role: undefined })
  const chips = chipsOf(view)
  assert.deepEqual(chips.map(node => node.props.disabled), [false, true, true])
  assert.match(collectText(chips[1]), /…/)
})

test('quote_prompt_puts_quote_block_before_question', () => {
  assert.equal(quotePrompt(null, '  问题 '), '问题')
  assert.equal(quotePrompt('a\nb', '问题'), '> a\n> b\n\n问题')
})

test('quote_store_attaches_clears_and_notifies', () => {
  clearQuote()
  let notified = 0
  const unsubscribe = subscribeQuote(() => { notified += 1 })
  assert.equal(attachQuote('   '), false)
  assert.equal(currentQuote(), null)
  assert.equal(attachQuote('  原文片段  '), true)
  assert.equal(currentQuote(), '原文片段')
  clearQuote()
  assert.equal(currentQuote(), null)
  unsubscribe()
  attachQuote('不再通知')
  assert.equal(notified, 2)
  clearQuote()
})

test('quote_card_removes_pending_quote', () => {
  bindFakeRuntime()
  let removed = false
  const view = QuoteCard({ t, text: '原文片段', onRemove: () => { removed = true } })
  const text = collectText(view)
  assert.match(text, /quoteCardTitle/)
  assert.match(text, /原文片段/)
  const remove = findAll(view, node => node.type === 'button' && node.props['aria-label'] === 'quoteRemove')[0]
  remove.props.onClick()
  assert.equal(removed, true)
})

test('chat_compose_shows_quote_card_and_sends_quote_only', () => {
  bindFakeRuntime()
  clearQuote()
  attachQuote('原文片段')
  let sent = 0
  const compose = () => ChatCompose({
    t,
    workspaceId: 'w1',
    draft: '',
    setDraft: () => {},
    sending: false,
    send: async () => { sent += 1 },
    chatInputRef: { current: null },
  })
  const withQuote = compose()
  const cards = findAll(withQuote, node => node.type === QuoteCard)
  assert.equal(cards.length, 1)
  assert.equal(cards[0].props.text, '原文片段')
  const send = findAll(withQuote, node => node.props?.className === 'dsh-readpilot-chat-send')[0]
  assert.equal(send.props.disabled, false)
  send.props.onClick()
  assert.equal(sent, 1)

  cards[0].props.onRemove()
  assert.equal(currentQuote(), null)
  const withoutQuote = compose()
  assert.equal(findAll(withoutQuote, node => node.type === QuoteCard).length, 0)
  const disabled = findAll(withoutQuote, node => node.props?.className === 'dsh-readpilot-chat-send')[0]
  assert.equal(disabled.props.disabled, true)
})

function renderPanel(chatTab: string, calls: any) {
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
  const close = findAll(overlay, node => node.type === 'button' && node.props.className === 'dsh-readpilot-chat-close')[0]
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

function composerWith(nativeInputRef: any, calls: any) {
  return useReaderComposer({
    call: (async () => ({})) as any,
    t,
    screen: {
      kind: 'book',
      detail: { book: { id: 'b1', title: '书' } },
      content: { title: '第一章', blocks: [] },
    } as any,
    activeBookId: 'b1',
    snapshot: null,
    setSnapshot: () => {},
    setError: () => {},
    selection: { text: '  原文片段  ', blockIndex: 0, offset: 0, x: 0, y: 0 },
    setSelection: () => { calls.selection = null },
    annotations: [],
    chat: {
      setDraft: value => { calls.draft = value },
      setChatOpen: value => { calls.open = value },
      setChatTab: value => { calls.tab = value },
      setChatError: value => { calls.error = value },
      chatInputRef: { current: null },
    },
    nativeInputRef,
    epubFrameRef: { current: null },
  })
}

test('ask_companion_inserts_native_quote_or_attaches_card', () => {
  bindFakeRuntime()
  clearQuote()
  const native: any = {}
  composerWith({
    current: {
      inputActions: {
        insertQuote: (text: string) => { native.inserted = text; return true },
        setDraft: (text: string) => { native.draft = text },
      },
    },
  }, native).askCompanion()
  assert.equal(native.inserted, '原文片段')
  assert.equal(native.draft, undefined)
  assert.equal(currentQuote(), null)
  assert.equal(native.open, true)
  assert.equal(native.tab, 'chat')

  const fallback: any = {}
  composerWith({ current: null }, fallback).askCompanion()
  assert.equal(currentQuote(), '原文片段')
  assert.equal(fallback.open, true)
  clearQuote()
})
