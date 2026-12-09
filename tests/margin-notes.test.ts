import test from 'node:test'
import assert from 'node:assert/strict'
import { Event, parseHTML } from 'linkedom'
import {
  bookmarkPosition,
  currentReadingSpot,
  readBlockSpans,
  readingSpot,
} from '../src/client/modules/notes/bookmark-position.ts'
import {
  anchorRects,
  createMarginCard,
  floatBox,
  hasMarginBody,
  marginRoom,
  stackTops,
} from '../src/client/modules/notes/margin-notes.ts'
import { blockJumpFraction } from '../src/client/lib/helpers.ts'

interface Rect {
  left: number
  right: number
  top: number
  bottom: number
  width: number
  height: number
}

function rect(left: number, top: number, right: number, bottom: number): Rect {
  return { left, right, top, bottom, width: right - left, height: bottom - top }
}

function stubRects(element: Element, rects: Rect[]): void {
  ;(element as unknown as { getClientRects: () => Rect[] }).getClientRects = () => rects
}

function stubBox(element: Element, box: Rect): void {
  ;(element as unknown as { getBoundingClientRect: () => Rect }).getBoundingClientRect = () => box
}

function click(element: Element): void {
  ;(element as unknown as { dispatchEvent: (event: unknown) => void }).dispatchEvent(new Event('click'))
}

function buttonsOf(card: Element): Element[] {
  return Array.from(card.querySelectorAll('button')) as unknown as Element[]
}

const t = ((key: string) => key) as (key: string) => string

test('bookmark_spot_follows_reading_edge', () => {
  const spans = [
    { index: 0, left: 0, top: 0, bottom: 100, length: 200 },
    { index: 1, left: 0, top: 100, bottom: 300, length: 400 },
  ]
  assert.deepEqual(readingSpot(spans, 0), { blockIndex: 0, offset: 0 })
  assert.deepEqual(readingSpot(spans, 200), { blockIndex: 1, offset: 200 })
  assert.deepEqual(readingSpot(spans, 250), { blockIndex: 1, offset: 300 })
  assert.equal(readingSpot([], 0), null)
})

test('bookmark_spot_reads_double_column_in_order', () => {
  const spans = [
    { index: 5, left: 400, top: 0, bottom: 100, length: 100 },
    { index: 4, left: 0, top: 0, bottom: 100, length: 100 },
  ]
  assert.deepEqual(readingSpot(spans, 0), { blockIndex: 4, offset: 0 })
})

test('bookmark_spot_keeps_the_part_above_the_edge', () => {
  const { document } = parseHTML(
    '<html><body><div class="dsh-readpilot-reader-inner"><p data-block-index="3">跨页的一段文字</p></div></body></html>',
  )
  const inner = document.querySelector('.dsh-readpilot-reader-inner') as unknown as Element
  const block = inner.querySelector('[data-block-index]') as unknown as Element
  stubRects(block, [rect(0, -200, 700, -100), rect(0, 0, 700, 100)])
  const spans = readBlockSpans(inner, { top: 0, bottom: 400, left: 0, right: 700 })
  assert.equal(spans.length, 1)
  assert.equal(spans[0].top, -200)
  assert.equal(spans[0].bottom, 100)
  assert.deepEqual(readingSpot(spans, 0), { blockIndex: 3, offset: Math.round(7 * 200 / 300) })
})

test('bookmark_spot_measures_the_visible_column', () => {
  const { document } = parseHTML(
    '<html><body><div class="dsh-readpilot-reader"><div class="dsh-readpilot-reader-inner">'
    + '<p data-block-index="0">第一段</p><p data-block-index="1">第二段内容</p>'
    + '</div></div></body></html>',
  )
  const reader = document.querySelector('.dsh-readpilot-reader') as unknown as Element
  const inner = document.querySelector('.dsh-readpilot-reader-inner') as unknown as Element
  stubBox(reader, rect(0, 0, 1000, 600))
  stubBox(inner, rect(100, 0, 800, 2000))
  const blocks = Array.from(inner.querySelectorAll('[data-block-index]')) as unknown as Element[]
  stubRects(blocks[0], [rect(100, -200, 800, 100)])
  stubRects(blocks[1], [rect(100, 100, 800, 300)])
  assert.deepEqual(currentReadingSpot(reader), { blockIndex: 0, offset: 2 })
})

test('bookmark_spot_falls_back_to_chapter_start', () => {
  const { document } = parseHTML('<html><body><div class="dsh-readpilot-reader"></div></body></html>')
  const reader = document.querySelector('.dsh-readpilot-reader') as unknown as Element
  assert.equal(currentReadingSpot(reader), null)
  assert.equal(currentReadingSpot(null), null)
  assert.deepEqual(bookmarkPosition(null), { blockIndex: 0, offset: 0 })
})

test('bookmark_spot_maps_back_to_block_fraction', () => {
  const spans = [{ index: 2, left: 0, top: 0, bottom: 200, length: 400 }]
  const spot = readingSpot(spans, 100)
  assert.deepEqual(spot, { blockIndex: 2, offset: 200 })
  assert.equal(blockJumpFraction(spot!.offset, spans[0].length), 0.5)
})

test('margin_room_needs_space_beside_the_column', () => {
  assert.deepEqual(marginRoom(0, 1200, 980), { left: 992, width: 196 })
  assert.deepEqual(marginRoom(0, 1400, 900), { left: 912, width: 200 })
  assert.equal(marginRoom(0, 1000, 980), null)
})

test('margin_cards_align_with_anchor_and_stack', () => {
  const tops = stackTops(
    [{ id: 'a', top: 100 }, { id: 'b', top: 110 }, { id: 'c', top: 400 }],
    [50, 50, 50],
  )
  assert.deepEqual(tops, [100, 162, 400])
})

test('margin_float_flips_above_when_blocked', () => {
  const anchor = { left: 100, right: 300, top: 500, bottom: 520 }
  const size = { width: 200, height: 80 }
  assert.deepEqual(floatBox(anchor, size, { top: 0, bottom: 800, width: 800 }), { left: 100, top: 532 })
  assert.deepEqual(floatBox(anchor, size, { top: 0, bottom: 560, width: 800 }), { left: 100, top: 408 })
  assert.deepEqual(
    floatBox({ left: 700, right: 760, top: 10, bottom: 30 }, size, { top: 0, bottom: 800, width: 800 }),
    { left: 588, top: 42 },
  )
})

test('margin_anchor_unions_highlight_hits', () => {
  const { document } = parseHTML(
    '<html><body><div class="dsh-readpilot-note-layer">'
    + '<div class="dsh-readpilot-note-hit" data-note-id="n1"></div>'
    + '<div class="dsh-readpilot-note-hit" data-note-id="n1"></div>'
    + '<div class="dsh-readpilot-note-hit" data-note-id="n2"></div>'
    + '</div></body></html>',
  )
  const layer = document.querySelector('.dsh-readpilot-note-layer') as unknown as Element
  const hits = Array.from(layer.querySelectorAll('.dsh-readpilot-note-hit')) as unknown as Element[]
  stubBox(hits[0], rect(100, 200, 400, 220))
  stubBox(hits[1], rect(100, 240, 300, 260))
  stubBox(hits[2], rect(100, 400, 300, 420))
  const anchors = anchorRects(layer)
  assert.deepEqual(anchors.get('n1'), { left: 100, right: 400, top: 200, bottom: 260 })
  assert.deepEqual(anchors.get('n2'), { left: 100, right: 300, top: 400, bottom: 420 })
  assert.equal(anchorRects(null).size, 0)
})

test('margin_card_opens_and_deletes_through_handlers', () => {
  const { document } = parseHTML('<html><body></body></html>')
  const note = { id: 'n1', kind: 'annotation', note: '旁边写的想法' } as never
  const events: string[] = []
  const card = createMarginCard(document as unknown as Document, note, t, {
    open: (entry: { id: string }) => events.push(`open:${entry.id}`),
    remove: (entry: { id: string }) => events.push(`remove:${entry.id}`),
  })
  assert.equal(card.dataset.noteId, 'n1')
  assert.equal(card.dataset.floating, undefined)
  const buttons = buttonsOf(card)
  assert.equal(buttons.length, 2)
  assert.equal(buttons[0].textContent, '旁边写的想法')
  assert.equal(buttons[1].textContent, 'delete')
  click(buttons[0])
  click(buttons[1])
  assert.deepEqual(events, ['open:n1', 'remove:n1'])
})

test('margin_float_card_can_be_dismissed', () => {
  const { document } = parseHTML('<html><body></body></html>')
  const note = { id: 'n2', kind: 'annotation', note: '浮层里的批注' } as never
  let closed = 0
  const card = createMarginCard(document as unknown as Document, note, t, {
    open: () => {},
    remove: () => {},
    close: () => { closed += 1 },
  }, true)
  assert.equal(card.dataset.floating, 'true')
  const buttons = buttonsOf(card)
  assert.equal(buttons.length, 3)
  assert.equal(buttons[1].textContent, 'close')
  click(buttons[1])
  assert.equal(closed, 1)
})

test('margin_card_skips_notes_without_body', () => {
  assert.equal(hasMarginBody({ kind: 'annotation', note: '有内容' } as never), true)
  assert.equal(hasMarginBody({ kind: 'annotation', note: '  ' } as never), false)
  assert.equal(hasMarginBody({ kind: 'bookmark', note: '书签' } as never), false)
})
