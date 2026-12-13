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

test('reading_surfaces_leave_room_for_the_floating_bar', () => {
  const clearance = Number(/--rp-reader-bar-clearance:(\d+)px/.exec(CSS)?.[1] ?? 0)
  assert.ok(clearance >= 62, '胶囊高 44px、离底 10px，再留 8px 空隙')
  assert.ok(CSS.includes('padding:12px 20px var(--rp-reader-bar-clearance)'), '原版正文底部预留胶囊高度')
  assert.ok(CSS.includes('padding-block-end:var(--rp-reader-bar-clearance)'), 'PDF 整页模式同样预留底部空隙')
})
