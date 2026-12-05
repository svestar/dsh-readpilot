import test from 'node:test'
import assert from 'node:assert/strict'
import { literalMatchRanges } from '../src/client/modules/reader/search-highlight.ts'

test('search_highlight_literal_ranges', () => {
  assert.deepEqual(literalMatchRanges('Hello hello HELLO', 'hello'), [
    { start: 0, end: 5 },
    { start: 6, end: 11 },
    { start: 12, end: 17 },
  ])
  assert.deepEqual(literalMatchRanges('阅读是阅读', '阅读'), [
    { start: 0, end: 2 },
    { start: 3, end: 5 },
  ])
})

test('search_highlight_literal_ranges_skips_overlap_and_empty_input', () => {
  assert.deepEqual(literalMatchRanges('aaaa', 'aa'), [
    { start: 0, end: 2 },
    { start: 2, end: 4 },
  ])
  assert.deepEqual(literalMatchRanges('', '阅读'), [])
  assert.deepEqual(literalMatchRanges('阅读', ''), [])
  assert.deepEqual(literalMatchRanges('阅读', '笔记'), [])
})

test('search_highlight_literal_ranges_treats_query_as_literal', () => {
  assert.deepEqual(literalMatchRanges('a.b axb a.b', 'a.b'), [
    { start: 0, end: 3 },
    { start: 8, end: 11 },
  ])
  assert.deepEqual(literalMatchRanges('a+b a+b', 'a+b'), [
    { start: 0, end: 3 },
    { start: 4, end: 7 },
  ])
})
