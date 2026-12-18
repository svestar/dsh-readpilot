import test from 'node:test'
import assert from 'node:assert/strict'
import { bindFakeRuntime, collectText, findAll } from './support/vdom.ts'
import { ReaderBar } from '../src/client/modules/reader/ReaderBar.ts'
import { readerBarSource } from '../src/client/modules/reader/paging.ts'

const t = (key: string) => key
const hasClass = (node: any, name: string) => String(node.props?.className ?? '').split(/\s+/).includes(name)

function props(overrides: any = {}) {
  return {
    t,
    format: 'txt',
    mode: 'paged',
    layout: 'single',
    chapterIndex: 0,
    chapterTotal: 1,
    pageStart: 1,
    pageEnd: 1,
    pageTotal: 2,
    percent: 20,
    canPrev: false,
    canNext: true,
    onPrev: () => {},
    onNext: () => {},
    pageInput: '1',
    setPageInput: () => {},
    onPageCommit: () => {},
    translationControl: 'TRANSLATE',
    onHistory: () => {},
    ...overrides,
  }
}

test('reader_bar_shows_translation_and_history_inline', () => {
  bindFakeRuntime()
  const tree = ReaderBar(props())
  assert.equal(findAll(tree, node => hasClass(node, 'dsh-readpilot-bar-menu')).length, 0)
  assert.equal(findAll(tree, node => hasClass(node, 'dsh-readpilot-bar-history')).length, 1)
  assert.ok(collectText(tree).includes('TRANSLATE'))
  assert.equal(findAll(tree, node => hasClass(node, 'dsh-readpilot-bar-actions')).length, 1)
})

test('reader_bar_main_mode_keeps_actions_in_bar', () => {
  bindFakeRuntime()
  const calls: string[] = []
  const tree = ReaderBar({
    ...props(),
    zoom: 1,
    onZoom: () => {},
    onBookmark: () => { calls.push('bookmark') },
  })
  assert.equal(findAll(tree, node => hasClass(node, 'dsh-readpilot-bar-menu')).length, 0)
  assert.equal(findAll(tree, node => hasClass(node, 'dsh-readpilot-bar-zoom')).length, 1)
  assert.equal(findAll(tree, node => hasClass(node, 'dsh-readpilot-bar-history')).length, 1)
  assert.equal(findAll(tree, node => hasClass(node, 'dsh-readpilot-bar-actions')).length, 1)
  const bookmark = findAll(tree, node => hasClass(node, 'dsh-readpilot-bar-bookmark'))[0]
  assert.ok(bookmark, '书签入口在阅读控制栏')
  bookmark.props.onClick()
  assert.deepEqual(calls, ['bookmark'])
})

test('reader_bar_marks_current_page_bookmark', () => {
  bindFakeRuntime()
  const calls: string[] = []
  const tree = ReaderBar({
    ...props(),
    onBookmark: () => { calls.push('bookmark') },
    bookmarkActive: true,
  })
  const bookmark = findAll(tree, node => hasClass(node, 'dsh-readpilot-bar-bookmark'))[0]
  assert.ok(bookmark, '当前页书签入口存在')
  assert.equal(bookmark.props['aria-label'], 'removeBookmark')
  assert.equal(bookmark.props['aria-pressed'], 'true')
  assert.equal(bookmark.props['data-active'], 'true')
  bookmark.props.onClick()
  assert.deepEqual(calls, ['bookmark'])
})

test('reader_bar_hides_zoom_for_pdf_reflow', () => {
  bindFakeRuntime()
  const tree = ReaderBar({ ...props(), format: 'pdf', reflow: true, zoom: 1, onZoom: () => {} })
  assert.equal(findAll(tree, node => hasClass(node, 'dsh-readpilot-bar-zoom')).length, 0)
})

test('reader_bar_source_uses_text_pager_for_reflow', () => {
  assert.equal(readerBarSource('pdf', false, 'paged'), 'pdf')
  assert.equal(readerBarSource('pdf', true, 'paged'), 'text-paged')
  assert.equal(readerBarSource('epub', false, 'paged'), 'epub-paged')
  assert.equal(readerBarSource('epub', false, 'scroll'), 'epub-scroll')
  assert.equal(readerBarSource('epub', true, 'paged'), 'text-paged')
  assert.equal(readerBarSource('epub', true, 'scroll'), 'text-scroll')
  assert.equal(readerBarSource('txt', true, 'paged'), 'text-paged')
  assert.equal(readerBarSource('md', true, 'scroll'), 'text-scroll')
})
