import test from 'node:test'
import assert from 'node:assert/strict'
import { buildVisibleContext, VISIBLE_TEXT_BUDGET, visibleRangeOf } from '../src/host/modules/reading/visible-context.ts'

const chapter = {
  id: 'c001',
  title: '第一章',
  blocks: [
    { text: '第一段' },
    { text: '第二段内容' },
    { text: '第三段' },
  ],
}

test('visible_context_builds_text_locators_and_offsets', () => {
  const visible = buildVisibleContext('book-1', chapter, [0, 2])
  assert.ok(visible)
  assert.equal(visible.chapterId, 'c001')
  assert.equal(visible.text, '第一段\n\n第三段')
  assert.deepEqual(visible.blocks.map(block => block.blockIndex), [0, 2])
  assert.equal(visible.blocks[0].locator, 'book-1:c001:0')
  // 章节文本按 `\n\n` 拼接：第一段(3) + 分隔(2) + 第二段内容(5) + 分隔(2) = 12。
  assert.equal(visible.blocks[1].locator, 'book-1:c001:12')
  assert.deepEqual(visible.blocks.map(block => block.characters), [3, 3])
  assert.equal(visible.characters, visible.text.length)
  assert.equal(visible.truncated, false)
  assert.equal(visible.omittedBlocks, 0)
})

test('visible_range_reports_block_and_character_bounds', () => {
  assert.deepEqual(visibleRangeOf(chapter, [2, 0, 0]), {
    chapterId: 'c001',
    blockStart: 0,
    blockEnd: 2,
    offsetStart: 0,
    offsetEnd: 15,
  })
  assert.deepEqual(visibleRangeOf(chapter, [1]), {
    chapterId: 'c001',
    blockStart: 1,
    blockEnd: 1,
    offsetStart: 5,
    offsetEnd: 10,
  })
  assert.equal(visibleRangeOf(chapter, []), null)
  assert.equal(visibleRangeOf(chapter, [99, -1]), null)
})

test('visible_context_ignores_unknown_and_duplicate_indexes', () => {
  const visible = buildVisibleContext('book-1', chapter, [2, 2, 99, -1, 0])
  assert.ok(visible)
  assert.deepEqual(visible.blocks.map(block => block.blockIndex), [0, 2])
  assert.equal(buildVisibleContext('book-1', chapter, []), null)
  assert.equal(buildVisibleContext('book-1', chapter, [99]), null)
})

test('visible_context_truncates_to_budget_and_reports_omitted_blocks', () => {
  const visible = buildVisibleContext('book-1', chapter, [0, 1, 2], 8)
  assert.ok(visible)
  assert.equal(visible.text, '第一段\n\n第二段')
  assert.ok(visible.characters <= 8, String(visible.characters))
  assert.equal(visible.truncated, true)
  assert.deepEqual(visible.blocks.map(block => block.characters), [3, 3])
  assert.equal(visible.omittedBlocks, 1)
})

test('visible_context_falls_back_to_the_default_budget', () => {
  const long = { id: 'c002', title: '长章', blocks: [{ text: '字'.repeat(5000) }] }
  const visible = buildVisibleContext('book-1', long, [0], 0)
  assert.ok(visible)
  assert.equal(visible.characters, VISIBLE_TEXT_BUDGET)
  assert.equal(visible.truncated, true)
  assert.equal(VISIBLE_TEXT_BUDGET, 2400)
})
