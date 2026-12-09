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
