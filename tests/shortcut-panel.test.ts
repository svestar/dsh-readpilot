import test from 'node:test'
import assert from 'node:assert/strict'
import { SHORTCUT_COMMANDS, shortcutCommandStates } from '../src/client/modules/shortcuts/shortcut-catalog.ts'
import {
  closeShortcutPanel,
  getShortcutPanel,
  openShortcutPanel,
  publishShortcutPanel,
  subscribeShortcutPanel,
} from '../src/client/modules/shortcuts/shortcut-panel-store.ts'
import {
  clearHostShortcutFailure,
  hostShortcutFailureLines,
  recordHostShortcutFailure,
} from '../src/client/modules/reader/shortcut-bridge.ts'
import type { ShortcutAvailability } from '../src/client/modules/shortcuts/shortcut-catalog.ts'

const registered = { registered: true, failure: null }

function availability(overrides: Partial<ShortcutAvailability> = {}): ShortcutAvailability {
  return {
    scanOnly: false,
    paged: true,
    searchOpen: false,
    hasSelection: false,
    host: { search: registered, bookmark: registered },
    ...overrides,
  }
}

function stateOf(id: string, input: ShortcutAvailability) {
  const row = shortcutCommandStates(input).find(item => item.command.id === id)
  assert.ok(row, `缺少命令 ${id}`)
  return row
}

test('shortcut_panel_lists_every_command', () => {
  const ids = SHORTCUT_COMMANDS.map(command => command.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const id of ['search', 'bookmark', 'immersive', 'next', 'prev', 'close-search', 'clear-selection', 'shortcut-panel', 'host:search', 'host:bookmark']) {
    assert.ok(ids.includes(id), `缺少命令 ${id}`)
  }
  for (const command of SHORTCUT_COMMANDS) {
    assert.ok(command.keys.length > 0)
    assert.ok(command.labelKey.startsWith('shortcutCmd'))
  }
  assert.deepEqual(SHORTCUT_COMMANDS.filter(command => command.settings).map(command => command.id), ['next', 'prev'])
})

test('shortcut_panel_marks_current_availability', () => {
  assert.equal(stateOf('search', availability()).available, true)
  assert.equal(stateOf('search', availability({ scanOnly: true })).noteKey, 'shortcutOffScanOnly')
  assert.equal(stateOf('bookmark', availability({ scanOnly: true })).available, false)
  assert.equal(stateOf('next', availability({ paged: false })).noteKey, 'shortcutOffScroll')
  assert.equal(stateOf('prev', availability({ paged: false })).available, false)
  assert.equal(stateOf('close-search', availability({ searchOpen: true })).available, true)
  assert.equal(stateOf('close-search', availability()).noteKey, 'shortcutOffNoSearch')
  assert.equal(stateOf('clear-selection', availability({ hasSelection: true })).available, true)
  assert.equal(stateOf('clear-selection', availability()).noteKey, 'shortcutOffNoSelection')
  assert.equal(stateOf('immersive', availability({ scanOnly: true, paged: false })).available, true)
  assert.equal(stateOf('shortcut-panel', availability({ scanOnly: true, paged: false })).available, true)
  assert.equal(stateOf('bookmark', availability()).noteKey, 'shortcutHostTaken')
})

test('shortcut_panel_disables_host_commands_on_scanned_pdf', () => {
  for (const id of ['host:search', 'host:bookmark']) {
    const row = stateOf(id, availability({ scanOnly: true }))
    assert.equal(row.available, false)
    assert.equal(row.noteKey, 'shortcutOffScanOnly')
  }
})

test('shortcut_panel_marks_unregistered_host_commands', () => {
  const rejected = { registered: false, failure: { reason: 'rejected' as const, detail: 'Unsupported Web shortcut' } }
  const missing = { registered: false, failure: { reason: 'no-service' as const, detail: '' } }
  const search = stateOf('host:search', availability({ host: { search: rejected, bookmark: registered } }))
  assert.equal(search.available, false)
  assert.equal(search.noteKey, 'shortcutHostRejected')
  assert.equal(search.detail, 'Unsupported Web shortcut')
  const bookmark = stateOf('host:bookmark', availability({ host: { search: registered, bookmark: missing } }))
  assert.equal(bookmark.available, false)
  assert.equal(bookmark.noteKey, 'shortcutHostNoService')
  assert.equal(stateOf('host:search', availability()).available, true)
  assert.equal(stateOf('host:search', availability()).noteKey, 'shortcutHostRegistered')
  // 宿主命令失效时插件内按键必须仍然可用。
  assert.equal(stateOf('search', availability({ host: { search: rejected, bookmark: rejected } })).available, true)
  assert.equal(stateOf('bookmark', availability({ host: { search: rejected, bookmark: rejected } })).noteKey, null)
})

test('shortcut_panel_store_opens_closes_and_publishes', () => {
  let calls = 0
  const off = subscribeShortcutPanel(() => { calls += 1 })
  publishShortcutPanel(null, null)
  assert.equal(getShortcutPanel().open, false)
  openShortcutPanel()
  assert.equal(getShortcutPanel().open, false, '没有阅读页状态时不能打开面板')
  const openSettings = () => { calls += 100 }
  publishShortcutPanel(availability(), openSettings)
  assert.equal(getShortcutPanel().open, false)
  openShortcutPanel()
  assert.equal(getShortcutPanel().open, true)
  assert.equal(getShortcutPanel().openReaderSettings, openSettings)
  openShortcutPanel()
  assert.equal(calls, 3, '重复打开不重复通知')
  closeShortcutPanel()
  closeShortcutPanel()
  assert.equal(getShortcutPanel().open, false)
  openShortcutPanel()
  publishShortcutPanel(null, null)
  assert.equal(getShortcutPanel().open, false, '离开阅读页时面板关闭')
  assert.equal(getShortcutPanel().availability, null)
  off()
  const before = calls
  publishShortcutPanel(availability(), null)
  assert.equal(calls, before)
})

test('host_shortcut_failure_lines_report_every_failure', () => {
  const t = (key: string) => key
  clearHostShortcutFailure('search')
  clearHostShortcutFailure('bookmark')
  assert.deepEqual(hostShortcutFailureLines(t), [])
  recordHostShortcutFailure('search', { reason: 'rejected', detail: 'Unsupported Web shortcut' })
  recordHostShortcutFailure('bookmark', { reason: 'no-service', detail: '' })
  assert.deepEqual(hostShortcutFailureLines(t), [
    'shortcutCmdHostSearch：shortcutHostRejected（Unsupported Web shortcut）',
    'shortcutCmdHostBookmark：shortcutHostNoService',
  ])
  clearHostShortcutFailure('search')
  assert.deepEqual(hostShortcutFailureLines(t), ['shortcutCmdHostBookmark：shortcutHostNoService'])
  clearHostShortcutFailure('bookmark')
})
