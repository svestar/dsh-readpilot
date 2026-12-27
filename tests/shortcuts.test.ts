import test from 'node:test'
import assert from 'node:assert/strict'
import { READER_SHORTCUT_DEFAULTS, readerShortcut, shortcutBlocked } from '../src/client/modules/reader/shortcuts.ts'
import { useReaderShortcuts } from '../src/client/modules/reader/use-reader-shortcuts.ts'
import { readerShortcutBridge, setReaderShortcutBridge } from '../src/client/modules/reader/shortcut-bridge.ts'
import { getShortcutPanel, publishShortcutPanel } from '../src/client/modules/shortcuts/shortcut-panel-store.ts'
import { bindSearchRuntime } from './support/search-runtime.ts'

const base = { searchOpen: false, hasSelection: false, paged: true }
const noHost = { search: false, bookmark: false }

test('reader_shortcuts_map_keys', () => {
  assert.equal(readerShortcut({ key: 'ArrowRight' }, base), 'next')
  assert.equal(readerShortcut({ key: 'PageDown' }, base), 'next')
  assert.equal(readerShortcut({ key: ' ' }, base), 'next')
  assert.equal(readerShortcut({ key: 'ArrowLeft' }, base), 'prev')
  assert.equal(readerShortcut({ key: 'PageUp' }, base), 'prev')
  assert.equal(readerShortcut({ key: 'f' }, base), 'search')
  assert.equal(readerShortcut({ key: 'F', ctrlKey: true }, base), 'search')
  assert.equal(readerShortcut({ key: 'b' }, base), 'bookmark')
  assert.equal(readerShortcut({ key: 'i' }, base), 'immersive')
  assert.equal(readerShortcut({ key: 'I' }, base), 'immersive')
  assert.equal(readerShortcut({ key: 'i', repeat: true }, base), null)
  assert.equal(readerShortcut({ key: 'ArrowRight', repeat: true }, base), null)
  assert.equal(readerShortcut({ key: 'i', targetTag: 'INPUT' }, base), null)
  assert.equal(readerShortcut({ key: 'i', ctrlKey: true }, base), null)
  assert.equal(readerShortcut({ key: 'Escape' }, base), null)
  assert.equal(readerShortcut({ key: 'Escape' }, { ...base, hasSelection: true }), 'clear-selection')
  assert.equal(readerShortcut({ key: 'Escape' }, { ...base, searchOpen: true }), 'close-search')
})

test('reader_shortcuts_ignore_typing_and_modifiers', () => {
  assert.equal(readerShortcut({ key: 'ArrowRight', targetTag: 'INPUT' }, base), null)
  assert.equal(readerShortcut({ key: 'ArrowRight', targetTag: 'textarea' }, base), null)
  assert.equal(readerShortcut({ key: 'f', contentEditable: true }, base), null)
  assert.equal(readerShortcut({ key: 'ArrowRight', altKey: true }, base), null)
  assert.equal(readerShortcut({ key: 'b', ctrlKey: true }, base), null)
  assert.equal(readerShortcut({ key: 'ArrowRight' }, { ...base, paged: false }), null)
  assert.equal(readerShortcut({ key: 'f', isComposing: true }, base), null)
})

test('reader_shortcut_defaults_cover_host_profiles', () => {
  const profiles = [
    'desktop:macos',
    'desktop:windows',
    'desktop:linux',
    'web:macos',
    'web:windows',
    'web:linux',
  ] as const
  for (const command of ['search', 'bookmark'] as const) {
    for (const profile of profiles) {
      const value = READER_SHORTCUT_DEFAULTS[command][profile]
      assert.ok(value)
      assert.match(value.code, /^[A-Z][A-Za-z]+$/)
      assert.ok(Array.isArray(value.modifiers ?? []))
    }
  }
  assert.deepEqual(READER_SHORTCUT_DEFAULTS.search['web:windows'].modifiers, ['primary'])
  assert.deepEqual(READER_SHORTCUT_DEFAULTS.bookmark['desktop:macos'].modifiers, [])
})

test('reader_shortcuts_open_the_panel_with_question_mark', () => {
  assert.equal(readerShortcut({ key: '?' }, base), 'shortcut-panel')
  assert.equal(readerShortcut({ key: '?', targetTag: 'INPUT' }, base), null)
  assert.equal(readerShortcut({ key: '?', contentEditable: true }, base), null)
  assert.equal(readerShortcut({ key: '?', ctrlKey: true }, base), null)
  assert.equal(readerShortcut({ key: '?', altKey: true }, base), null)
  assert.equal(readerShortcut({ key: '?', isComposing: true }, base), null)
  assert.equal(readerShortcut({ key: '/' }, base), null)
})

test('reader_shortcuts_fall_back_when_the_host_command_is_missing', () => {
  // 宿主命令没注册成功时按键不能没有反应：搜索与书签都回到插件内处理。
  assert.equal(shortcutBlocked('search', { command: true, scanOnly: false, hostRegistered: noHost }), false)
  assert.equal(shortcutBlocked('bookmark', { command: false, scanOnly: false, hostRegistered: noHost }), false)
  // 宿主命令注册成功后，Ctrl/Cmd+F 与 b 交给宿主，避免重复触发。
  assert.equal(shortcutBlocked('search', { command: true, scanOnly: false, hostRegistered: { search: true, bookmark: false } }), true)
  assert.equal(shortcutBlocked('search', { command: false, scanOnly: false, hostRegistered: { search: true, bookmark: false } }), false)
  assert.equal(shortcutBlocked('bookmark', { command: false, scanOnly: false, hostRegistered: { search: false, bookmark: true } }), true)
  // 扫描版与其它动作不受宿主命令影响。
  assert.equal(shortcutBlocked('search', { command: false, scanOnly: true, hostRegistered: noHost }), true)
  assert.equal(shortcutBlocked('bookmark', { command: false, scanOnly: true, hostRegistered: noHost }), true)
  assert.equal(shortcutBlocked('next', { command: false, scanOnly: true, hostRegistered: noHost }), false)
  assert.equal(shortcutBlocked('shortcut-panel', { command: false, scanOnly: true, hostRegistered: noHost }), false)
})

test('reader_shortcuts_ignore_interactive_targets', () => {
  for (const targetTag of ['BUTTON', 'button', 'SUMMARY', 'A', 'a']) {
    assert.equal(readerShortcut({ key: ' ', targetTag }, base), null)
    assert.equal(readerShortcut({ key: 'ArrowRight', targetTag }, base), null)
    assert.equal(readerShortcut({ key: 'b', targetTag }, base), null)
  }
  assert.equal(readerShortcut({ key: ' ', interactive: true }, base), null)
  assert.equal(readerShortcut({ key: '?', interactive: true }, base), null)
  assert.equal(readerShortcut({ key: ' ', targetTag: 'DIV' }, base), 'next')
})

function resetShortcutRuntime() {
  setReaderShortcutBridge(null)
  publishShortcutPanel(null, null)
}

function installWindow() {
  const listeners = new Map<string, Set<(event: any) => void>>()
  const win = {
    addEventListener(type: string, listener: (event: any) => void) {
      const group = listeners.get(type) ?? new Set()
      group.add(listener)
      listeners.set(type, group)
    },
    removeEventListener(type: string, listener: (event: any) => void) {
      listeners.get(type)?.delete(listener)
    },
    dispatch(type: string, event: any) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
    },
  }
  const host = globalThis as any
  const previous = host.window
  host.window = win
  return {
    win,
    restore() {
      if (previous === undefined) delete host.window
      else host.window = previous
    },
  }
}

function shortcutOptions() {
  const calls = { search: 0, bookmark: 0, pages: [] as number[], immersive: false }
  const options = {
    screen: { kind: 'book' },
    prefs: { scanOnly: false, effectiveMode: 'paged', immersive: false, setImmersive: (value: boolean) => { calls.immersive = value } },
    view: { visual: null, textPager: { goPage: (delta: number) => { calls.pages.push(delta) } } },
    selection: null,
    setSelection: () => {},
    searchOpen: false,
    closeSearch: () => {},
    toggleSearch: () => { calls.search += 1 },
    toggleBookmark: async () => { calls.bookmark += 1 },
    openSettings: () => {},
  }
  return { options, calls }
}

function keyEvent(target: any, key = ' ') {
  const event: any = {
    key, target, defaultPrevented: false, ctrlKey: false, metaKey: false, altKey: false, isComposing: false,
    preventDefault() { event.defaultPrevented = true },
  }
  return event
}

test('reader_shortcuts_block_scan_only_bridge', () => {
  resetShortcutRuntime()
  const windowEnv = installWindow()
  try {
    const runtime = bindSearchRuntime()
    const { options, calls } = shortcutOptions()
    options.prefs = { ...options.prefs, scanOnly: true }
    runtime.render(() => useReaderShortcuts(options as any))
    assert.equal(getShortcutPanel().availability?.scanOnly, true)
    assert.ok(readerShortcutBridge)
    readerShortcutBridge!.search()
    readerShortcutBridge!.bookmark()
    assert.equal(calls.search, 0)
    assert.equal(calls.bookmark, 0)
    options.prefs = { ...options.prefs, scanOnly: false }
    runtime.render(() => useReaderShortcuts(options as any))
    readerShortcutBridge!.search()
    readerShortcutBridge!.bookmark()
    assert.equal(calls.search, 1)
    assert.equal(calls.bookmark, 1)
  } finally {
    windowEnv.restore()
    resetShortcutRuntime()
  }
})

test('reader_shortcuts_skip_interactive_targets_and_held_keys_in_keydown', () => {
  resetShortcutRuntime()
  const windowEnv = installWindow()
  try {
    const runtime = bindSearchRuntime()
    const { options, calls } = shortcutOptions()
    runtime.render(() => useReaderShortcuts(options as any))
    const insideButton = { tagName: 'path', isContentEditable: false, closest: () => ({}) }
    const blocked = keyEvent(insideButton)
    windowEnv.win.dispatch('keydown', blocked)
    assert.equal(blocked.defaultPrevented, false)
    assert.deepEqual(calls.pages, [])
    const body = { tagName: 'DIV', isContentEditable: false, closest: () => null }
    const held = keyEvent(body, 'i')
    held.repeat = true
    windowEnv.win.dispatch('keydown', held)
    assert.equal(held.defaultPrevented, false)
    assert.equal(options.prefs.immersive, false)
    const first = keyEvent(body, 'i')
    windowEnv.win.dispatch('keydown', first)
    options.prefs.immersive = calls.immersive
    assert.equal(first.defaultPrevented, true)
    assert.equal(calls.immersive, true)
    const paged = keyEvent(body)
    windowEnv.win.dispatch('keydown', paged)
    assert.equal(paged.defaultPrevented, true)
    assert.deepEqual(calls.pages, [1])
  } finally {
    windowEnv.restore()
    resetShortcutRuntime()
  }
})
