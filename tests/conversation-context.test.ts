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

/** 胶囊与配置卡只读状态和 setter，状态对象只需非空即可。 */
function memoryControl(calls: any, overrides: Partial<MemoryState> = {}): MemoryState {
  return {
    status: { active: true, bookActive: true } as MemoryView,
    loading: false,
    error: '',
    busy: false,
    refresh: async () => {},
    setMode: async value => { calls.memoryMode = value },
    setBookState: async value => { calls.memoryBook = value },
    setBookReader: async value => { calls.memoryReader = value },
    setBookFollow: async value => { calls.memoryFollow = value },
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
    status: { effectiveSource: 'book', bookSource: 'book', playPrompt: true, globalPlayPrompt: true, bookText: '本书角色', globalText: '全局角色' } as RoleState,
    loading: false,
    error: '',
    busy: false,
    refresh: async () => {},
    setEnabled: async value => { calls.roleEnabled = value; calls.roleLog.push(`enabled:${value}`) },
    setBookSource: async value => { calls.roleBookSource = value; calls.roleLog.push(`source:${value}`) },
    setPlayPrompt: async value => { calls.rolePlay = value; calls.roleLog.push(`play:${value}`) },
    setGlobalPlayPrompt: async value => { calls.roleGlobalPlay = value; calls.roleLog.push(`globalPlay:${value}`) },
    saveCard: async () => {},
    restoreHistory: async () => {},
    removeHistory: async () => {},
    clearHistory: async () => {},
    undo: async () => {},
    clear: async () => {},
    ...overrides,
  }
}

function renderContext(calls: any, summary: any) {
  bindFakeRuntime()
  return ConversationContext({
    t,
    summary,
    onOpen: panel => { calls.panel = panel },
    onOpenSettings: () => { calls.settings = true },
  })
}

/** 面板顶部的配置：折叠行 + 本书一行 + 只读的全局默认。 */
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
    () => { calls.openSettings = (calls.openSettings ?? 0) + 1 },
  )
}

const capsulesOf = (view: any) => findAll(view, node => node.props?.className === 'dsh-readpilot-context-capsule')
const segmentsOf = (card: any) => findAll(card, node => node.props?.className === 'dsh-readpilot-segment')
const segmentOf = (card: any, label: string) => segmentsOf(card).filter(node => collectText(node) === label)[0]

test('context_capsules_open_their_own_panel', () => {
  const calls: any = {}
  const view = renderContext(calls, { notes: false, memory: 'global', role: 'global' })
  const capsules = capsulesOf(view)
  assert.equal(capsules.length, 3)
  assert.ok(capsules.every(node => node.type === 'button'), '整颗胶囊就是一个按钮')
  assert.deepEqual(capsules.map(node => node.props.title), ['contextOpenNotes', 'contextOpenMemory', 'contextOpenRole'])
  assert.ok(capsules.every(node => node.props['data-state'] === undefined), '三颗胶囊一律高亮，不带开关灰态')
  const panels = ['notes', 'memory', 'role']
  capsules.forEach((node, index) => {
    node.props.onClick()
    assert.equal(calls.panel, panels[index])
  })
  assert.match(collectText(view), /memoryPresetGlobal/)
  assert.match(collectText(view), /roleSourceGlobal/)
})

test('context_capsules_show_placeholder_until_state_loads', () => {
  const calls: any = {}
  const view = renderContext(calls, { notes: false, memory: undefined, role: undefined })
  const capsules = capsulesOf(view)
  assert.ok(capsules.every(node => node.props.disabled === undefined), '胶囊只负责打开面板，状态没加载也要能点')
  assert.match(collectText(capsules[1]), /…/)
})

test('context_scope_in_panel_only_changes_the_book', () => {
  const calls: any = {}
  const cards = renderScopes(calls, { notes: false })
  segmentOf(cards.notes, 'memoryBookOn').props.onClick()
  assert.equal(calls.notesBook, 'on')
  segmentOf(cards.role, 'roleSourceDefault').props.onClick()
  assert.equal(calls.roleBookSource, 'default', '面板里切本书来源不动全局默认')
  assert.equal(segmentOf(cards.notes, 'memoryModeOn'), undefined, '笔记面板里不改全局默认')
  assert.equal(segmentOf(cards.role, 'roleModeCustom'), undefined, '角色面板里不改全局默认')
  assert.match(collectText(cards.notes), /featureGlobal.*memoryModeOff.*scopeEditInSettings/s, '全局默认只读并给设置入口')
  let prevented = false
  const link = findAll(cards.notes, node => node.props?.className === 'dsh-readpilot-scope-global-link')[0]
  link.props.onClick({ preventDefault() { prevented = true } })
  assert.equal(prevented, true, '点在设置里修改不能顺带展开或收起这一行')
  assert.equal(calls.openSettings, 1)
})

test('memory_scope_follows_global_by_default', () => {
  const calls: any = {}
  const cards = renderScopes(calls, {
    notes: false,
    memory: { status: { active: true, readerActive: true, bookActive: true, book: 'inherit', readerBook: 'inherit' } as MemoryView },
  })
  assert.match(collectText(cards.memory), /memoryFollowGlobalHint/, '默认只显示跟随说明')
  assert.equal(findAll(cards.memory, node => collectText(node) === 'featureGlobalMemory').length, 0, '跟随时不展开两张卡')
  segmentOf(cards.memory, 'memoryCustom').props.onClick()
  assert.equal(calls.memoryFollow, false, '切自定义走 setBookFollow')
})

test('memory_scope_custom_shows_two_switches', () => {
  const calls: any = {}
  const cards = renderScopes(calls, {
    notes: false,
    memory: { status: { active: true, readerActive: true, bookActive: true, book: 'on', readerBook: 'off' } as MemoryView },
  })
  assert.match(collectText(cards.memory), /memoryPresetBoth/, '折叠行显示当前四态')
  assert.equal(segmentOf(cards.memory, 'memoryPresetBoth'), undefined, '四态只作状态显示，不当按钮文案')
  assert.equal(findAll(cards.memory, node => node.props?.className === 'dsh-readpilot-scope-global-link').length, 1, '折叠行保留在设置中修改全局默认')
  // 第一行是范围，第二行全局记忆，第三行本书记忆。
  const rows = findAll(cards.memory, node => node.props?.className === 'dsh-readpilot-settings-row')
  const segmentsOfRow = (index: number) => findAll(rows[index], node => node.props?.className === 'dsh-readpilot-segment')
  segmentsOfRow(1).filter(node => collectText(node) === 'memoryUseOff')[0].props.onClick()
  assert.equal(calls.memoryReader, 'off', '面板里关的是本书的全局记忆，不动全局开关')
  segmentsOfRow(2).filter(node => collectText(node) === 'memoryUseOff')[0].props.onClick()
  assert.equal(calls.memoryBook, 'off', '本书记忆仍可单独关')
  assert.equal(calls.memoryMode, undefined, '面板不再写全局默认')
})

test('role_capsule_only_shows_a_role_source', () => {
  const calls: any = {}
  const blank = { effectiveSource: 'default', bookText: '   ', globalText: '' } as RoleState
  const cards = renderScopes(calls, { role: { status: blank } })
  assert.equal(findAll(cards.role, node => node.type === 'summary')[0].props.title, 'roleCapsuleUnsetHint')

  const view = renderContext(calls, { notes: false, memory: 'off', role: 'default' })
  const capsule = capsulesOf(view)[2]
  assert.match(collectText(capsule), /roleSourceDefault/)
  assert.doesNotMatch(collectText(capsule), /roleCapsuleUnset/)
  capsule.props.onClick()
  assert.equal(calls.panel, 'role', '胶囊仍要能打开面板去写卡')
})

test('role_scope_offers_three_sources_and_play_toggle', () => {
  const calls: any = {}
  const cards = renderScopes(calls, {
    role: {
      status: {
        bookSource: 'book',
        playPrompt: true,
        bookText: '',
        globalText: '全局角色',
        effectiveSource: 'global',
      } as RoleState,
    },
  })
  const labels = segmentsOf(cards.role).map(node => collectText(node))
  assert.ok(labels.includes('memoryFollowGlobal'), '第一档是跟随全局')
  assert.ok(labels.includes('roleSourceDefault'), '第二档是默认角色')
  assert.ok(labels.includes('roleSourceBook'), '第三档是本书角色')
  assert.match(collectText(cards.role), /roleBookEmptyFallsBack.*roleSourceGlobal/s, '本书卡为空时说明实际来源')
  const rows = findAll(cards.role, node => node.props?.className === 'dsh-readpilot-settings-row')
  const playRow = rows[rows.length - 1]
  findAll(playRow, node => collectText(node) === 'memoryModeOff')[0].props.onClick()
  assert.equal(calls.rolePlay, false, '边界提示开关单独走 setPlayPrompt')
  assert.match(collectText(cards.role), /rolePlayPromptHint/, '开启时说明声明与边界')

  const off = renderScopes(calls, {
    role: { status: { bookSource: 'inherit', playPrompt: false, bookText: '', globalText: '', effectiveSource: 'global' } as RoleState },
  })
  assert.match(collectText(off.role), /rolePlayPromptOffHint/, '关闭时说明模型会自认角色')
  assert.ok(
    findAll(off.role, node => node.props?.className === 'dsh-readpilot-backup-warning').length > 0,
    '关闭后不再注入边界提示，用警示样式提示风险',
  )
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
