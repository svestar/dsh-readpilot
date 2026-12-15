import test from 'node:test'
import assert from 'node:assert/strict'
import { CSS } from '../src/client/styles/index.ts'

test('style_sheets_carry_no_backticks', () => {
  assert.equal(
    CSS.includes('`'),
    false,
    '样式字符串里的反引号会提前结束模板字面量，让 CSS 被当作脚本执行，插件因此无法激活',
  )
})

test('sheets_use_a_solid_background', () => {
  assert.ok(CSS.includes('--rp-sheet-bg:#ffffff'), '浅色主题用不透明底色')
  assert.ok(CSS.includes('@media (prefers-color-scheme: dark){:root{--rp-sheet-bg:#1b1b22}}'), '深色主题单独给固定色')
  assert.ok(CSS.includes('body[data-ds-dark-theme]{--rp-sheet-bg:#1b1b22}'), '手动深色主题不被系统主题覆盖')
  assert.ok(CSS.includes('body:not([data-ds-dark-theme]){--rp-sheet-bg:#ffffff}'), '手动浅色主题不被系统深色覆盖')
  const sheet = CSS.match(/\.dsh-readpilot-chat-sheet\{[^}]*\}/)?.[0] ?? ''
  assert.ok(sheet.includes('background:var(--rp-sheet-bg)'), '笔记、记忆、角色面板不再用半透明宿主层背景')
})

test('reading_surfaces_leave_room_for_the_floating_bar', () => {
  const clearance = Number(/--rp-reader-bar-clearance:(\d+)px/.exec(CSS)?.[1] ?? 0)
  assert.ok(clearance >= 62, '胶囊高 44px、离底 10px，再留 8px 空隙')
  assert.ok(CSS.includes('padding:12px 20px var(--rp-reader-bar-clearance)'), '原版正文底部预留胶囊高度')
  assert.ok(CSS.includes('padding-block-end:var(--rp-reader-bar-clearance)'), 'PDF 整页模式同样预留底部空隙')
})

test('native_companion_style_survives_factory_wrapper', () => {
  assert.ok(CSS.includes('.dsh-readpilot-native-chat [data-conversation-content]'))
  assert.equal(CSS.includes('.dsh-readpilot-native-chat>[data-conversation-content]'), false)
})

test('chat_context_sheets_stay_above_dsh_chat_chrome', () => {
  const sheet = CSS.match(/\.dsh-readpilot-chat-sheet\{[^}]*\}/)?.[0] ?? ''
  const zIndex = Number(/z-index:(\d+)/.exec(sheet)?.[1] ?? 0)
  assert.ok(zIndex >= 10, '记忆/角色等覆盖层必须盖住宿主的代码块与输入区')
})

test('theme_tokens_use_current_dsh_names', () => {
  assert.ok(CSS.includes('--dsw-alias-state-warn-primary'))
  assert.equal(CSS.includes('--dsw-alias-state-warning-primary'), false)
})
