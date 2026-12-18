import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CompanionSettings } from '../src/client/modules/companion/CompanionSettings.ts'
import { CompanionGlobalSettings } from '../src/client/modules/companion/CompanionGlobalSettings.ts'
import { ConversationContext } from '../src/client/modules/companion/ConversationContext.ts'
import { DEFAULT_COMPANION_SETTINGS } from '../src/shared/contracts/companion.ts'
import {
  companionSettingsPath,
  defaultCompanionSettings,
  loadCompanionSettings,
  saveCompanionSettings,
  updateCompanionSettings,
} from '../src/host/modules/companion/settings-store.ts'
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
  bookSource: 'inherit',
  playPrompt: true,
  globalPlayPrompt: true,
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
      setBookReader: async value => { calls.memoryReader = value },
      setBookFollow: async value => { calls.memoryFollow = value },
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
      setBookSource: async value => { calls.roleBookSource = value },
      setPlayPrompt: async value => { calls.rolePlay = value },
      setGlobalPlayPrompt: async value => { calls.roleGlobalPlay = value },
      saveCard: async () => {},
      restoreHistory: async () => {},
      removeHistory: async () => {},
      clearHistory: async () => {},
      undo: async () => {},
      clear: async () => {},
    },
    onOpenTab: tab => { calls.tab = tab },
  })
}

test('companion_settings_renders_three_scopes_and_auto_apply', () => {
  const view = renderSettings()
  const group = findAll(view, node => node.props?.className === 'dsh-readpilot-settings-group')[0]
  assert.equal(group.type, 'div')
  const text = collectText(view)
  assert.match(text, /companionSettingsSubtitle/)
  assert.match(text, /三体/)
  assert.match(text, /featureNotes/)
  assert.match(text, /featureMemory/)
  assert.match(text, /featureRole/)
  assert.match(text, /featureAutoApply/)
  assert.match(text, /featureNotesHint/)
  assert.match(text, /memoryPresetNoneHint/)
})

test('companion_settings_only_changes_global_scopes', () => {
  const calls: any = {}
  const view = renderSettings({ calls, role: roleState({ enabled: false, effectiveSource: 'default', globalPlayPrompt: false }) })
  const buttons = findAll(view, node => node.type === 'button')
  const byText = (label: string) => buttons.filter(node => collectText(node) === label)

  byText('memoryModeOn')[0].props.onClick()
  assert.equal(calls.notesGlobal, true)
  byText('memoryModeOn')[1].props.onClick()
  assert.equal(calls.memoryMode, 'on')
  byText('roleModeCustom')[0].props.onClick()
  assert.equal(calls.roleEnabled, true)
  byText('memoryModeOn')[2].props.onClick()
  assert.equal(calls.roleGlobalPlay, true, '抽屉里改的是全局边界提示')
  byText('memoryModeOn')[3].props.onClick()
  assert.equal(calls.autoApply, true)
  assert.equal(byText('memoryBookOn').length, 0, '设置里不再出现本书覆盖')
  assert.equal(byText('roleSourceBook').length, 0, '设置里不再出现本书覆盖')

  byText('featureManage')[0].props.onClick()
  assert.equal(calls.tab, 'long')
  byText('featureManage')[1].props.onClick()
  assert.equal(calls.tab, 'memory')
  byText('featureManage')[2].props.onClick()
  assert.equal(calls.tab, 'role')
})

test('companion_settings_renders_global_boundary_prompt_row', () => {
  const calls: any = {}
  const view = renderSettings({ calls, role: roleState({ globalPlayPrompt: false }) })
  const row = findAll(view, node => node.props?.className === 'dsh-readpilot-settings-row')
    .find(node => collectText(node).startsWith('rolePlayPrompt'))
  assert.ok(row, '抽屉里有全局边界提示行')
  findAll(row, node => node.type === 'button' && collectText(node) === 'memoryModeOn')[0].props.onClick()
  assert.equal(calls.roleGlobalPlay, true)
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
  assert.match(text, /memoryPresetGlobal/)
  assert.match(text, /memoryReaderOnlyHint/)
})

test('context_gear_opens_companion_settings', () => {
  const calls: any = {}
  bindFakeRuntime()
  const view = ConversationContext({
    t: (key: string) => key,
    summary: { notes: false, memory: 'global', role: 'default' },
    onOpen: () => {},
    onOpenSettings: () => { calls.settings = true },
  })
  const text = collectText(view)
  assert.match(text, /memoryPresetGlobal/)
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
      roles: { enabled: false, books: {}, playPrompt: true, playPrompts: {} },
      autoApplyNotes: false,
    },
    busy: false,
    error: '',
    onNotesGlobal: value => { calls.notes = value },
    onMemoryMode: value => { calls.memory = value },
    onRoleEnabled: value => { calls.role = value },
    onRolePlayPrompt: value => { calls.rolePlayPrompt = value },
    onAutoApply: () => { calls.autoApply = true },
  })
  const text = collectText(view)
  const group = findAll(view, node => node.props?.className === 'dsh-readpilot-settings-group')[0]
  assert.equal(group.type, 'div')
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
  const playPromptRow = findAll(view, node => node.props?.className === 'dsh-readpilot-settings-row')
    .find(node => collectText(node).startsWith('rolePlayPrompt'))
  assert.ok(playPromptRow, '无书时也有全局边界提示词开关')
  const playPromptButtons = findAll(playPromptRow, node => node.type === 'button')
  playPromptButtons[1].props.onClick()
  assert.equal(calls.rolePlayPrompt, false)
  byText('memoryModeOn')[3].props.onClick()
  assert.equal(calls.autoApply, true)
})

test('companion_settings_read_io_error_rejects_without_overwrite', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-companion-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const original = { ...DEFAULT_COMPANION_SETTINGS, notesGlobal: true, notes: { book1: true } }
  await saveCompanionSettings(dir, original)
  const busy = Object.assign(new Error('resource busy'), { code: 'EBUSY' })
  const readText = async () => { throw busy }
  await assert.rejects(() => loadCompanionSettings(dir, { readText }), error => error === busy)
  let mutated = false
  await assert.rejects(
    () => updateCompanionSettings(dir, current => {
      mutated = true
      return { ...current, notesGlobal: false }
    }, { readText }),
    error => error === busy,
  )
  assert.equal(mutated, false)
  assert.deepEqual(await loadCompanionSettings(dir), original)
})

test('companion_settings_missing_or_corrupt_file_uses_defaults', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-companion-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  assert.deepEqual(await loadCompanionSettings(dir), DEFAULT_COMPANION_SETTINGS)
  await writeFile(companionSettingsPath(dir), '{broken', 'utf8')
  assert.deepEqual(await loadCompanionSettings(dir), DEFAULT_COMPANION_SETTINGS)
})

test('companion_settings_default_factory_returns_independent_copies', () => {
  const expected = structuredClone(DEFAULT_COMPANION_SETTINGS)
  const first = defaultCompanionSettings()
  const second = defaultCompanionSettings()
  first.notes.book1 = true
  first.memory.mode = 'on'
  first.memory.books.book1 = 'on'
  first.roles.enabled = false
  first.roles.playPrompts.book1 = false
  assert.deepEqual(DEFAULT_COMPANION_SETTINGS, expected, '默认常量不被实例修改污染')
  assert.deepEqual(second, expected, '两个实例不共享嵌套对象')
})

test('companion_settings_default_copies_are_independent', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-readpilot-companion-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const expected = structuredClone(DEFAULT_COMPANION_SETTINGS)
  const missing = await loadCompanionSettings(dir)
  missing.notes.book1 = true
  missing.memory.mode = 'on'
  missing.memory.books.book1 = 'on'
  missing.roles.books.book1 = 'book'
  missing.roles.playPrompts.book1 = false
  assert.deepEqual(DEFAULT_COMPANION_SETTINGS, expected, '默认常量不被调用方修改污染')
  assert.deepEqual(await loadCompanionSettings(dir), expected, '缺失文件每次返回独立默认结构')

  await writeFile(companionSettingsPath(dir), '{broken', 'utf8')
  const corrupt = await loadCompanionSettings(dir)
  corrupt.memory.bookReaders = { book1: 'off' }
  corrupt.roles.enabled = false
  assert.deepEqual(DEFAULT_COMPANION_SETTINGS, expected)
  assert.deepEqual(await loadCompanionSettings(dir), expected, '损坏文件每次返回独立默认结构')
})
