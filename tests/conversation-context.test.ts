import test from 'node:test'
import assert from 'node:assert/strict'
import { ChatCompose } from '../src/client/modules/companion/ChatContent.ts'
import { ConversationContext } from '../src/client/modules/companion/ConversationContext.ts'
import { contextScopeCards } from '../src/client/modules/companion/context-scope.ts'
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
    role: roleControl(calls, roleOverrides),
    onOpen: panel => { calls.panel = panel },
    onOpenSettings: () => { calls.settings = true },
  })
}

/** 面板顶部的完整配置卡：每张卡是开关、全局、本书三行。 */
function renderScopes(
  calls: any,
  options: { notes?: boolean; memory?: Partial<MemoryState>; role?: Partial<RoleControlState> } = {},
) {
  bindFakeRuntime()
  return contextScopeCards(
    t,
    {
      enabled: options.notes === true,
      busy: false,
      global: false,
      state: 'inherit',
      setGlobal: async value => { calls.notesGlobal = value },
      setBookState: async value => { calls.notesBook = value },
    },
    memoryControl(calls, options.memory),
    roleControl(calls, options.role),
  )
}

const capsulesOf = (view: any) => findAll(view, node => node.props?.className === 'dsh-readpilot-context-capsule')
const segmentsOf = (card: any) => findAll(card, node => node.props?.className === 'dsh-readpilot-segment')
const segmentOf = (card: any, label: string) => segmentsOf(card).filter(node => collectText(node) === label)[0]
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

test('context_capsules_open_their_own_panel', () => {
  const calls: any = {}
  const view = renderContext(calls, { notes: false, memory: 'reader', role: 'global' })
  const capsules = capsulesOf(view)
  assert.equal(capsules.length, 3)
  assert.ok(capsules.every(node => node.type === 'button'), '整颗胶囊就是一个按钮')
  assert.deepEqual(capsules.map(node => node.props.title), ['contextOpenNotes', 'contextOpenMemory', 'contextOpenRole'])
  assert.deepEqual(capsules.map(node => node.props['data-state']), ['off', 'on', 'on'])
  const panels = ['notes', 'memory', 'role']
  capsules.forEach((node, index) => {
    node.props.onClick()
    assert.equal(calls.panel, panels[index])
  })
  assert.match(collectText(view), /memoryEffectiveReader/)
  assert.match(collectText(view), /roleSourceGlobal/)
})

test('context_capsules_show_placeholder_until_state_loads', () => {
  const calls: any = {}
  const view = renderContext(calls, { notes: false, memory: undefined, role: undefined })
  const capsules = capsulesOf(view)
  assert.ok(capsules.every(node => node.props.disabled === undefined), '胶囊只负责打开面板，状态没加载也要能点')
  assert.match(collectText(capsules[1]), /…/)
})

test('context_scopes_configure_switch_global_and_book_in_panel', async () => {
  const calls: any = {}
  const cards = renderScopes(calls, { notes: false })
  segmentOf(cards.notes, 'memoryEffectiveOn').props.onClick()
  assert.equal(calls.notesBook, 'on')
  segmentOf(cards.notes, 'memoryModeOn').props.onClick()
  assert.equal(calls.notesGlobal, true)
  segmentOf(cards.notes, 'memoryBookOff').props.onClick()
  assert.equal(calls.notesBook, 'off')
  segmentOf(cards.memory, 'memoryEffectiveOff').props.onClick()
  segmentOf(cards.role, 'memoryEffectiveOff').props.onClick()
  await settle()
  assert.equal(calls.memoryMode, 'off')
  assert.equal(calls.memoryBook, 'off')
  assert.deepEqual(calls.roleLog, ['book:false', 'enabled:false'])

  const off = renderScopes(calls, {
    notes: true,
    memory: { status: { active: false, bookActive: false } as MemoryView },
    role: { status: { effectiveSource: 'default', bookText: '本书角色', globalText: '全局角色' } as RoleState },
  })
  segmentOf(off.notes, 'memoryEffectiveOff').props.onClick()
  assert.equal(calls.notesBook, 'off')
  segmentOf(off.memory, 'memoryEffectiveOn').props.onClick()
  segmentOf(off.role, 'memoryEffectiveOn').props.onClick()
  await settle()
  assert.equal(calls.memoryMode, 'on')
  assert.equal(calls.memoryBook, 'inherit')
  assert.equal(calls.roleBook, true)
})

test('memory_switch_turning_on_restores_full_context_after_full_off', async () => {
  const calls: any = {}
  const cards = renderScopes(calls, { memory: { status: { active: false, bookActive: false } as MemoryView } })
  segmentOf(cards.memory, 'memoryEffectiveOn').props.onClick()
  await settle()
  assert.equal(calls.memoryMode, 'on')
  assert.equal(calls.memoryBook, 'inherit', '开启必须把本书卡拉回跟随全局，否则只剩读者卡')
})

test('role_switch_turning_on_restores_the_source_it_closed_from', async () => {
  const calls: any = {}
  const on = renderScopes(calls)
  segmentOf(on.role, 'memoryEffectiveOff').props.onClick()
  await settle()
  assert.deepEqual(calls.roleLog, ['book:false', 'enabled:false'])

  const off = renderScopes(calls, {
    role: { status: { effectiveSource: 'default', bookText: '本书角色', globalText: '全局角色' } as RoleState },
  })
  segmentOf(off.role, 'memoryEffectiveOn').props.onClick()
  await settle()
  assert.deepEqual(calls.roleLog.slice(2), ['book:true'], '关闭前是本书生效，重新开启只恢复本书来源')
})

test('role_switch_turning_on_falls_back_to_a_card_with_content', async () => {
  const calls: any = { remembered: 'global' }
  const off = renderScopes(calls, {
    role: { status: { effectiveSource: 'default', bookText: '本书角色', globalText: '' } as RoleState },
  })
  segmentOf(off.role, 'memoryEffectiveOn').props.onClick()
  await settle()
  assert.equal(calls.roleBook, true, '全局卡为空时必须改用有内容的本书卡，不能点了没反应')
})

test('role_switch_turning_on_prefers_the_book_card_without_history', async () => {
  const calls: any = {}
  const off = renderScopes(calls, {
    role: { status: { effectiveSource: 'default', bookText: '本书角色', globalText: '全局角色' } as RoleState },
  })
  segmentOf(off.role, 'memoryEffectiveOn').props.onClick()
  await settle()
  assert.equal(calls.roleBook, true, '没有历史记录时优先恢复本书卡')
})

test('role_switch_is_locked_when_both_cards_are_empty', () => {
  const calls: any = {}
  const blank = { effectiveSource: 'default', bookText: '   ', globalText: '' } as RoleState
  const cards = renderScopes(calls, { role: { status: blank } })
  assert.ok(segmentsOf(cards.role).slice(0, 2).every(node => node.props.disabled === true), '两卡都为空时开关必须禁用，不能点了没反应')
  assert.match(collectText(cards.role), /roleCapsuleUnsetHint/)

  const view = renderContext(calls, { notes: false, memory: 'off', role: 'default' }, { status: blank })
  const capsule = capsulesOf(view)[2]
  assert.match(collectText(capsule), /roleCapsuleUnset/)
  assert.doesNotMatch(collectText(capsule), /roleSourceDefault/)
  capsule.props.onClick()
  assert.equal(calls.panel, 'role', '胶囊仍要能打开面板去写卡')
})

test('role_switch_stays_enabled_when_a_card_has_content', () => {
  const calls: any = {}
  const cards = renderScopes(calls, {
    role: { status: { effectiveSource: 'default', bookText: '', globalText: '全局角色' } as RoleState },
  })
  assert.ok(segmentsOf(cards.role).slice(0, 2).every(node => node.props.disabled === false), '有内容的卡仍要能开关')
  assert.match(collectText(cards.role), /roleSettingsHint/)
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
