import test from 'node:test'
import assert from 'node:assert/strict'
import { PANEL_STYLES } from '../src/client/styles/panel.ts'
import { READER_STYLES } from '../src/client/styles/reader.ts'
import { SHELL_STYLES } from '../src/client/styles/shell.ts'
import { SHELL_CHAT_STYLES } from '../src/client/styles/shell-chat.ts'

/** 取出某条规则的声明体；规则不存在时返回空串，让断言直接失败。 */
function rule(styles: string, selector: string): string {
  return styles.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\{[^}]*\\}`))?.[0] ?? ''
}

test('reading_columns_use_the_stronger_divider', () => {
  assert.ok(rule(SHELL_STYLES, '.dsh-readpilot-toc').includes('border-right:1px solid var(--dsw-alias-border-l3)'))
  assert.ok(rule(SHELL_CHAT_STYLES, '.dsh-readpilot-chat').includes('border-left:1px solid var(--dsw-alias-border-l3)'))
  assert.ok(rule(SHELL_STYLES, '.dsh-readpilot-toc-title').includes('border-bottom:1px solid var(--dsw-alias-border-l2)'))
})

test('reader_headings_step_down_by_level', () => {
  assert.ok(READER_STYLES.includes('.dsh-readpilot-reader .dsh-readpilot-chapter-title{margin:0 0 1em;font-size:1.6em'))
  assert.ok(rule(READER_STYLES, '.dsh-readpilot-reader h1').includes('font-size:1.4em'))
  assert.ok(rule(READER_STYLES, '.dsh-readpilot-reader h2').includes('font-size:1.22em'))
  assert.ok(rule(READER_STYLES, '.dsh-readpilot-reader h3').includes('font-size:1.08em'))
  assert.ok(READER_STYLES.includes(
    '.dsh-readpilot-reader h4,.dsh-readpilot-reader h5,.dsh-readpilot-reader h6{margin:1.3em 0 .45em;font-size:1em'))
})

test('reader_code_blocks_use_shared_space_tokens', () => {
  assert.ok(rule(READER_STYLES, '.dsh-readpilot-reader pre').includes('padding:var(--rp-space-5) var(--rp-space-6)'))
  assert.ok(rule(READER_STYLES, '.dsh-readpilot-reader pre').includes('border-radius:var(--rp-radius-sm)'))
  assert.ok(rule(READER_STYLES, '.dsh-readpilot-reader code').includes('padding:1px var(--rp-space-1)'))
  assert.ok(rule(READER_STYLES, '.dsh-readpilot-reader blockquote').includes('padding:2px 0 2px var(--rp-space-6)'))
})

test('reader_tables_use_shared_space_tokens', () => {
  assert.ok(rule(SHELL_CHAT_STYLES, '.dsh-readpilot-table').includes('margin:0 0 var(--rp-space-6)'))
  assert.ok(rule(SHELL_CHAT_STYLES, '.dsh-readpilot-table th,.dsh-readpilot-table td')
    .includes('padding:var(--rp-space-2) var(--rp-space-3)'))
})

test('reader_column_keeps_its_measure', () => {
  assert.ok(rule(READER_STYLES, '.dsh-readpilot-reader-inner').includes('max-width:760px'))
})

test('receipt_tool_card_stays_one_line_until_expanded', () => {
  assert.ok(rule(PANEL_STYLES, '.dsh-readpilot-tool-receipt>summary').includes('white-space:nowrap'))
  assert.ok(rule(PANEL_STYLES, '.dsh-readpilot-tool-receipt>summary').includes('text-overflow:ellipsis'))
  assert.ok(PANEL_STYLES.includes('.dsh-readpilot-tool-receipt .dsh-readpilot-tool-card-raw{margin-top:var(--rp-space-2)}'))
})
