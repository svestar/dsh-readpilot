import test from 'node:test'
import assert from 'node:assert/strict'
import { publishedVisibleBlocks } from '../src/client/modules/reader/use-visible-blocks.ts'

const scope = 'book-1\u0000c001'
const collected = { scopeKey: scope, pageKey: '2:3', indexes: [4, 5] }

function publish(overrides: Partial<Parameters<typeof publishedVisibleBlocks>[0]> = {}) {
  return publishedVisibleBlocks({
    enabled: true,
    paged: true,
    layoutReady: true,
    scopeKey: scope,
    pageKey: '2:3',
    collected,
    ...overrides,
  })
}

test('visible_blocks_publish_only_for_the_collected_page', () => {
  assert.deepEqual(publish(), [4, 5])
})

test('visible_blocks_are_hidden_outside_text_mode', () => {
  assert.deepEqual(publish({ enabled: false }), [])
  assert.deepEqual(publish({ scopeKey: '' }), [])
})

test('visible_blocks_are_hidden_while_layout_is_measuring', () => {
  assert.deepEqual(publish({ layoutReady: false }), [])
})

test('visible_blocks_are_hidden_when_the_page_changes_until_recollected', () => {
  assert.deepEqual(publish({ pageKey: '4:5' }), [])
  assert.deepEqual(publish({ paged: false, pageKey: '' }), [])
})

test('visible_blocks_are_hidden_after_switching_book_or_chapter', () => {
  assert.deepEqual(publish({ scopeKey: 'book-2\u0000c001' }), [])
  assert.deepEqual(publish({ scopeKey: 'book-1\u0000c002' }), [])
})
