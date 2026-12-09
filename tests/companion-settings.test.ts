import test from 'node:test'
import assert from 'node:assert/strict'
import { CompanionSettings } from '../src/client/modules/companion/CompanionSettings.ts'
import { CompanionGlobalSettings } from '../src/client/modules/companion/CompanionGlobalSettings.ts'
import { ConversationContext } from '../src/client/modules/companion/ConversationContext.ts'
import { DEFAULT_COMPANION_SETTINGS } from '../src/shared/contracts/companion.ts'
import { bindFakeRuntime, collectText, findAll } from './support/vdom.ts'
import type { RoleState } from '../src/shared/contracts/role.ts'
import type { MemoryView } from '../src/client/modules/companion/MemoryPanel.ts'

const memoryView = (overrides: Partial<MemoryView> = {}): MemoryView => ({
  mode: 'off',
  book: 'inherit',
  effective: 'off',
  bookActive: false,
  readerActive: false,
  active: false,
  bookText: '',
  readerText: '',
  bookHistory: [],
  readerHistory: [],
  ...overrides,
})

const roleState = (overrides: Partial<RoleState> = {}): RoleState => ({
  enabled: true,
  bookEnabled: false,
  bookId: 'book1',
  globalText: '',
  bookText: '',
  defaultText: '默认角色',
  effectiveText: '默认角色',
  effectiveSource: 'default',
  globalHistory: [],
  bookHistory: [],
  ...overrides,
})

function renderSettings(options: {
  memory?: MemoryView
  role?: RoleState
  calls?: any
} = {}) {
  const calls = options.calls ?? {}
  bindFakeRuntime()
  return CompanionSettings({
    t: (key: string) => key,
    bookTitle: '三体',
    noteContext: {
      enabled: false,
      busy: false,
      global: false,
      state: 'inherit',
      setGlobal: async value => { calls.notesGlobal = value },
      setBookState: async value => { calls.notesBook = value },
    },
    autoApply: {
      enabled: false,
      busy: false,
      toggle: () => { calls.autoApply = true },
    },
    memory: {
      status: options.memory ?? memoryView(),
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
    },
    role: {
      status: options.role ?? roleState(),
      loading: false,
      error: '',
      busy: false,
      refresh: async () => {},
      setEnabled: async value => { calls.roleEnabled = value },
      setBookEnabled: async value => { calls.roleBook = value },
      saveCard: async () => {},
      restoreHistory: async () => {},
      removeHistory: async () => {},
      clearHistory: async () => {},
      undo: async () => {},
      clear: async () => {},
    },
    onOpenTab: tab => { calls.tab = tab },
    onClose: () => { calls.closed = true },
  })
}

test('companion_settings_renders_three_scopes_and_auto_apply', () => {
  const view = renderSettings()
  const panel = findAll(view, node => node.props?.className === 'dsh-readpilot-settings dsh-readpilot-companion-settings')[0]
  assert.equal(panel.type, 'div')
  assert.equal(panel.props.role, 'dialog')
  const text = collectText(view)
  assert.match(text, /companionSettingsTitle/)
  assert.match(text, /featureNotes/)
  assert.match(text, /featureMemory/)
  assert.match(text, /featureRole/)
  assert.match(text, /featureAutoApply/)
  assert.match(text, /featureNotesHint/)
  assert.match(text, /memoryReaderFollowsGlobal/)
})

test('companion_settings_changes_global_and_book_scopes', () => {
  const calls: any = {}
  const view = renderSettings({ calls, role: roleState({ enabled: false, effectiveSource: 'default' }) })
  const buttons = findAll(view, node => node.type === 'button')
  const byText = (label: string) => buttons.filter(node => collectText(node) === label)

  byText('memoryModeOn')[0].props.onClick()
  assert.equal(calls.notesGlobal, true)
  byText('memoryBookOn')[0].props.onClick()
  assert.equal(calls.notesBook, 'on')
  byText('memoryModeOn')[1].props.onClick()
  assert.equal(calls.memoryMode, 'on')
  byText('memoryBookOff')[1].props.onClick()
  assert.equal(calls.memoryBook, 'off')
  byText('roleModeCustom')[0].props.onClick()
  assert.equal(calls.roleEnabled, true)
  byText('roleBookUse')[0].props.onClick()
  assert.equal(calls.roleBook, true)
  byText('memoryModeOn')[2].props.onClick()
  assert.equal(calls.autoApply, true)

  byText('featureManage')[0].props.onClick()
  assert.equal(calls.tab, 'long')
  byText('featureManage')[1].props.onClick()
  assert.equal(calls.tab, 'memory')
  byText('featureManage')[2].props.onClick()
  assert.equal(calls.tab, 'role')
})

test('companion_settings_explains_book_memory_override', () => {
  const view = renderSettings({
    memory: memoryView({ mode: 'off', book: 'on', effective: 'on', bookActive: true, active: true }),
  })
  assert.match(collectText(view), /memoryOverrideHint/)
})

test('companion_settings_shows_reader_only_memory', () => {
  const view = renderSettings({
    memory: memoryView({ mode: 'on', book: 'off', effective: 'off', readerActive: true, active: true }),
  })
  const text = collectText(view)
  assert.match(text, /memoryEffectiveReader/)
  assert.match(text, /memoryReaderOnlyHint/)
})

test('context_gear_opens_companion_settings', () => {
  const calls: any = {}
  bindFakeRuntime()
  const view = ConversationContext({
    t: (key: string) => key,
    summary: { notes: false, memory: 'reader', role: 'default' },
    noteContext: {
      enabled: false,
      busy: false,
      global: false,
      state: 'inherit',
      setGlobal: async () => {},
      setBookState: async () => {},
    },
    memory: {
      status: memoryView({ mode: 'on', readerActive: true, active: true }),
      loading: false,
      error: '',
      busy: false,
      refresh: async () => {},
      setMode: async () => {},
      setBookState: async () => {},
      saveCard: async () => {},
      restoreHistory: async () => {},
      removeHistory: async () => {},
      clearHistory: async () => {},
      undo: async () => {},
      clear: async () => {},
    },
    role: {
      status: roleState(),
      loading: false,
      error: '',
      busy: false,
      refresh: async () => {},
      setEnabled: async () => {},
      setBookEnabled: async () => {},
      saveCard: async () => {},
      restoreHistory: async () => {},
      removeHistory: async () => {},
      clearHistory: async () => {},
      undo: async () => {},
      clear: async () => {},
    },
    onOpen: () => {},
    onOpenSettings: () => { calls.settings = true },
  })
  const text = collectText(view)
  assert.match(text, /memoryEffectiveReader/)
  assert.match(text, /roleSourceDefault/)

  const summary = findAll(view, node => node.props?.className === 'dsh-readpilot-chat-summary')[0]
  assert.ok(summary)
  const gear = findAll(summary, node => node.type === 'button' && node.props.title === 'companionSettingsOpen')[0]
  assert.ok(gear)
  gear.props.onClick()
  assert.equal(calls.settings, true)
})

test('companion_global_settings_changes_global_defaults', () => {
  const calls: any = {}
  bindFakeRuntime()
  const view = CompanionGlobalSettings({
    t: (key: string) => key,
    settings: {
      ...DEFAULT_COMPANION_SETTINGS,
      notesGlobal: false,
      memory: { mode: 'off', books: {} },
      roles: { enabled: false, books: {} },
      autoApplyNotes: false,
    },
    busy: false,
    error: '',
    onNotesGlobal: value => { calls.notes = value },
    onMemoryMode: value => { calls.memory = value },
    onRoleEnabled: value => { calls.role = value },
    onAutoApply: () => { calls.autoApply = true },
    onClose: () => { calls.closed = true },
  })
  const text = collectText(view)
  const panel = findAll(view, node => node.props?.className === 'dsh-readpilot-settings dsh-readpilot-companion-settings')[0]
  assert.equal(panel.type, 'div')
  assert.equal(panel.props.role, 'dialog')
  assert.match(text, /companionGlobalSubtitle/)
  assert.match(text, /companionGlobalNoBook/)
  assert.doesNotMatch(text, /featureBook/)

  const buttons = findAll(view, node => node.type === 'button')
  const byText = (label: string) => buttons.filter(node => collectText(node) === label)
  byText('memoryModeOn')[0].props.onClick()
  assert.equal(calls.notes, true)
  byText('memoryModeOn')[1].props.onClick()
  assert.equal(calls.memory, 'on')
  byText('roleModeCustom')[0].props.onClick()
  assert.equal(calls.role, true)
  byText('memoryModeOn')[2].props.onClick()
  assert.equal(calls.autoApply, true)
})
