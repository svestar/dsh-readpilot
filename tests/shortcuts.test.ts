import test from 'node:test'
import assert from 'node:assert/strict'
import { READER_SHORTCUT_DEFAULTS, readerShortcut, shortcutBlocked } from '../src/client/modules/reader/shortcuts.ts'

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
