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

test('reader_bar_is_docked_above_the_reading_surface', () => {
  const bar = CSS.match(/\.dsh-readpilot-bar\{[^}]*\}/)?.[0] ?? ''
  assert.ok(bar.includes('position:static'), '控制栏在文档流内，不悬浮')
  assert.ok(bar.includes('width:100%') && bar.includes('border-bottom:1px solid'), '控制栏贴顶横跨阅读区')
  assert.equal(bar.includes('position:absolute'), false)
  assert.equal(bar.includes('box-shadow'), false)
  assert.equal(CSS.includes('.dsh-readpilot-main[data-immersive="true"] .dsh-readpilot-bar'), false, '沉浸模式下控制栏保持显示')
  assert.match(CSS, /\.dsh-readpilot-sidebar-reader-root\{[^}]*container-type:inline-size/, '侧栏按自身宽度收敛控制栏')
  assert.equal(CSS.includes('--rp-reader-bar-clearance'), false, '不再为悬浮胶囊预留正文底部空白')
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

test('panel_narrow_media_query_keeps_mobile_overrides_inside', () => {
  const start = CSS.indexOf('@media (max-width:760px){.dsh-readpilot-book{grid-template-columns:1fr!important}')
  assert.ok(start >= 0, '窄屏书籍布局媒体查询存在')
  let depth = 0
  let end = start
  for (let index = start; index < CSS.length; index += 1) {
    if (CSS[index] === '{') depth += 1
    if (CSS[index] === '}') {
      depth -= 1
      if (depth === 0) {
        end = index + 1
        break
      }
    }
  }
  const block = CSS.slice(start, end)
  assert.ok(block.includes('.dsh-readpilot-page-frame{padding:18px 16px 64px}'), '窄屏页框内边距在媒体查询内')
  assert.ok(block.includes('.dsh-readpilot-pdf-spread{gap:8px}'), '窄屏 PDF 跨页间距在媒体查询内')
  assert.equal(CSS[end], '\n', '媒体查询后没有多余右括号')
  let opens = 0
  let closes = 0
  for (const character of CSS) {
    if (character === '{') opens += 1
    if (character === '}') closes += 1
  }
  assert.equal(opens, closes, '样式表花括号配对')
})
