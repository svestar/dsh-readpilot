import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { bindRuntime } from '../src/client/runtime.ts'
import { blockIndexAtOffset } from '../src/client/lib/helpers.ts'
import { useSearch } from '../src/client/modules/reader/use-search.ts'
import {
  applySearchHighlight,
  clearSearchHighlight,
  literalMatchRanges,
} from '../src/client/modules/reader/search-highlight.ts'
import type { CallRpc, Screen, SearchHit, SelectChapter } from '../src/client/lib/types.ts'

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

interface FakeRange {
  startContainer: any
  startOffset: number
  endContainer: any
  endOffset: number
  setStart(node: any, offset: number): void
  setEnd(node: any, offset: number): void
}

interface FakeHighlight {
  ranges: FakeRange[]
  add(range: FakeRange): void
}

/** linkedom 没有 Range 实现，只补高亮用到的 setStart/setEnd。 */
function setupContent(html: string): HTMLElement {
  const { document } = parseHTML(`<html><body><div id="content">${html}</div></body></html>`)
  ;(document as any).createRange = () => {
    const range: FakeRange = {
      startContainer: null,
      startOffset: 0,
      endContainer: null,
      endOffset: 0,
      setStart(node, offset) {
        range.startContainer = node
        range.startOffset = offset
      },
      setEnd(node, offset) {
        range.endContainer = node
        range.endOffset = offset
      },
    }
    return range
  }
  return document.getElementById('content') as unknown as HTMLElement
}

function installHighlightApi() {
  const registry = new Map<string, FakeHighlight>()
  class Highlight implements FakeHighlight {
    ranges: FakeRange[] = []
    add(range: FakeRange) {
      this.ranges.push(range)
    }
  }
  const host = globalThis as any
  const previousCss = host.CSS
  const previousHighlight = host.Highlight
  host.CSS = { highlights: registry }
  host.Highlight = Highlight
  return {
    registry,
    restore() {
      if (previousCss === undefined) delete host.CSS
      else host.CSS = previousCss
      if (previousHighlight === undefined) delete host.Highlight
      else host.Highlight = previousHighlight
    },
  }
}

function rangeText(range: FakeRange): string {
  const value = typeof range.startContainer?.nodeValue === 'string' ? range.startContainer.nodeValue : ''
  return value.slice(range.startOffset, range.endOffset)
}

test('search_highlight_apply_separates_active_block', (t) => {
  const api = installHighlightApi()
  t.after(() => api.restore())
  const container = setupContent(
    '<h1>program</h1>'
    + '<p data-block-index="0">Program and program.</p>'
    + '<p data-block-index="1">program</p>'
    + '<div data-translation-index="0">program</div>',
  )

  applySearchHighlight(container, 'program', 1)

  const all = api.registry.get('dsh-readpilot-search')?.ranges ?? []
  const active = api.registry.get('dsh-readpilot-search-active')?.ranges ?? []
  assert.deepEqual(all.map(rangeText), ['program', 'Program', 'program'])
  assert.deepEqual(active.map(rangeText), ['program'])
  assert.equal(
    active[0].startContainer.parentElement.closest('[data-block-index]').getAttribute('data-block-index'),
    '1',
  )
})

test('search_highlight_matches_across_inline_nodes_within_a_block', (t) => {
  const api = installHighlightApi()
  t.after(() => api.restore())
  const container = setupContent(
    '<p data-block-index="0"><strong>program</strong> and more</p>'
    + '<p data-block-index="1">foo</p>'
    + '<p data-block-index="2">bar</p>',
  )

  applySearchHighlight(container, 'program and', 0)
  const active = api.registry.get('dsh-readpilot-search-active')?.ranges ?? []
  assert.equal(active.length, 1)
  assert.equal(active[0].startContainer.nodeValue, 'program')
  assert.equal(active[0].startOffset, 0)
  assert.equal(active[0].endContainer.nodeValue, ' and more')
  assert.equal(active[0].endOffset, 4)
  assert.equal(api.registry.has('dsh-readpilot-search'), false)

  // 不跨 block 拼接，foo + bar 不应产生 oob 命中。
  applySearchHighlight(container, 'oob', null)
  assert.equal(api.registry.has('dsh-readpilot-search'), false)
  assert.equal(api.registry.has('dsh-readpilot-search-active'), false)
})

test('search_highlight_maps_result_offset_to_active_block', (t) => {
  const api = installHighlightApi()
  t.after(() => api.restore())
  const blocks = [{ text: 'first' }, { text: 'program' }]
  const container = setupContent('<p data-block-index="0">first</p><p data-block-index="1">program</p>')

  applySearchHighlight(container, 'program', blockIndexAtOffset(blocks, 8))
  assert.deepEqual(
    (api.registry.get('dsh-readpilot-search-active')?.ranges ?? []).map(rangeText),
    ['program'],
  )
})

test('search_highlight_offset_in_block_separator_belongs_to_previous_block', () => {
  const blocks = [{ text: '第一段' }, { text: '第二段内容' }, { text: '第三段' }]
  assert.equal(blockIndexAtOffset(blocks, 3), 0)
  assert.equal(blockIndexAtOffset(blocks, 4), 0)
  assert.equal(blockIndexAtOffset(blocks, 5), 1)
  assert.equal(blockIndexAtOffset(blocks, 11), 1)
  assert.equal(blockIndexAtOffset(blocks, 12), 2)
  assert.equal(blockIndexAtOffset([], 0), 0)
  assert.equal(blockIndexAtOffset(null, 0), 0)
})

test('search_highlight_skips_generated_list_and_footnote_labels', (t) => {
  const api = installHighlightApi()
  t.after(() => api.restore())
  const container = setupContent(
    '<div data-block-index="0" class="dsh-readpilot-li">'
    + '<span class="dsh-readpilot-li-marker">1.</span><span>item one</span></div>'
    + '<div data-block-index="1" class="dsh-readpilot-footnote">'
    + '<span class="dsh-readpilot-footnote-id">[1]</span><span>note text</span></div>',
  )

  applySearchHighlight(container, '1.', null)
  assert.equal(api.registry.has('dsh-readpilot-search'), false)

  applySearchHighlight(container, '[1]', null)
  assert.equal(api.registry.has('dsh-readpilot-search'), false)

  applySearchHighlight(container, 'note text', null)
  assert.deepEqual(
    (api.registry.get('dsh-readpilot-search')?.ranges ?? []).map(rangeText),
    ['note text'],
  )
})

test('search_highlight_skipped_nodes_break_text_runs', (t) => {
  const api = installHighlightApi()
  t.after(() => api.restore())
  const container = setupContent(
    '<p data-block-index="0">foo<span class="dsh-readpilot-li-marker">1.</span>bar</p>'
    + '<p data-block-index="1">text<sup class="dsh-readpilot-footnote-ref"><a href="#">1</a></sup>more</p>'
    + '<p data-block-index="2">left<span data-translation-index="0">译</span>right</p>',
  )

  applySearchHighlight(container, 'foobar', null)
  assert.equal(api.registry.has('dsh-readpilot-search'), false)

  applySearchHighlight(container, 'textmore', null)
  assert.equal(api.registry.has('dsh-readpilot-search'), false)

  applySearchHighlight(container, 'leftright', null)
  assert.equal(api.registry.has('dsh-readpilot-search'), false)

  applySearchHighlight(container, 'bar', null)
  assert.deepEqual(
    (api.registry.get('dsh-readpilot-search')?.ranges ?? []).map(rangeText),
    ['bar'],
  )

  applySearchHighlight(container, '1', null)
  assert.equal(api.registry.has('dsh-readpilot-search'), false)
})

test('search_highlight_apply_without_active_block_and_clear', (t) => {
  const api = installHighlightApi()
  t.after(() => api.restore())
  const container = setupContent('<p data-block-index="0">program</p>')
  const other: FakeHighlight = { ranges: [], add() {} }
  api.registry.set('other-plugin', other)

  applySearchHighlight(container, 'program', null)
  assert.deepEqual((api.registry.get('dsh-readpilot-search')?.ranges ?? []).map(rangeText), ['program'])
  assert.equal(api.registry.has('dsh-readpilot-search-active'), false)

  applySearchHighlight(container, '', null)
  assert.equal(api.registry.has('dsh-readpilot-search'), false)

  applySearchHighlight(container, 'program', null)
  clearSearchHighlight()
  assert.equal(api.registry.has('dsh-readpilot-search'), false)
  assert.equal(api.registry.get('other-plugin'), other)
})

function bindSearchRuntime() {
  let states: any[] = []
  const refs: any[] = []
  const cleanups = new Map<number, () => void>()
  const previousDeps = new Map<number, readonly unknown[] | undefined>()
  let cursor = 0
  let pending: Array<{ slot: number; run: () => void | (() => void); deps?: readonly unknown[] }> = []
  const React = {
    createElement() {
      return null
    },
    useState(initial: any) {
      const slot = cursor++
      if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial
      return [states[slot], (value: any) => {
        states[slot] = typeof value === 'function' ? value(states[slot]) : value
      }]
    },
    useRef(initial: any) {
      const slot = cursor++
      refs[slot] ??= { current: initial }
      return refs[slot]
    },
    useCallback(callback: any) {
      cursor += 1
      return callback
    },
    useMemo(factory: any) {
      cursor += 1
      return factory()
    },
    useEffect(run: () => void | (() => void), deps?: readonly unknown[]) {
      const slot = cursor++
      pending.push({ slot, run, deps })
    },
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives') {
      return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    }
    throw new Error(`unexpected require: ${name}`)
  })
  return {
    render<T>(hook: () => T): T {
      cursor = 0
      pending = []
      const value = hook()
      for (const effect of pending) {
        const previous = previousDeps.get(effect.slot)
        const unchanged = previous !== undefined
          && effect.deps !== undefined
          && previous.length === effect.deps.length
          && previous.every((item, index) => Object.is(item, effect.deps![index]))
        if (unchanged) continue
        cleanups.get(effect.slot)?.()
        const cleanup = effect.run()
        if (typeof cleanup === 'function') cleanups.set(effect.slot, cleanup)
        else cleanups.delete(effect.slot)
        previousDeps.set(effect.slot, effect.deps)
      }
      return value
    },
  }
}

test('search_highlight_clears_when_chapter_changes', async () => {
  const runtime = bindSearchRuntime()
  const options = {
    call: (async () => ({})) as unknown as CallRpc,
    screen: {
      kind: 'book',
      detail: { book: { id: 'b1' } },
      content: { chapterId: 'c1', title: 'One', blocks: [] },
    } as unknown as Screen,
    t: (key: string) => key,
    selectChapter: (async () => true) as SelectChapter,
    openLongNote: () => {},
    visualActive: false,
  }

  let search = runtime.render(() => useSearch(options))
  search.openSearchHit({ kind: 'text', bookId: 'b1', chapterId: 'c1', offset: 0 } as unknown as SearchHit, 'program')
  await Promise.resolve()
  await Promise.resolve()
  search = runtime.render(() => useSearch(options))
  assert.notEqual(search.searchHighlight, null)

  const nextScreen = {
    kind: 'book',
    detail: { book: { id: 'b1' } },
    content: { chapterId: 'c2', title: 'Two', blocks: [] },
  } as unknown as Screen
  runtime.render(() => useSearch({ ...options, screen: nextScreen }))
  search = runtime.render(() => useSearch({ ...options, screen: nextScreen }))
  assert.equal(search.searchHighlight, null)
})

test('search_highlight_clears_when_visual_mode_activates', async () => {
  const runtime = bindSearchRuntime()
  const screen = {
    kind: 'book',
    detail: { book: { id: 'b1' } },
    content: { chapterId: 'c1', title: 'One', blocks: [] },
  } as unknown as Screen
  const options = {
    call: (async () => ({})) as unknown as CallRpc,
    screen,
    t: (key: string) => key,
    selectChapter: (async () => true) as SelectChapter,
    openLongNote: () => {},
    visualActive: false,
  }

  let search = runtime.render(() => useSearch(options))
  search.openSearchHit({ kind: 'text', bookId: 'b1', chapterId: 'c1', offset: 3 } as unknown as SearchHit, 'program')
  await Promise.resolve()
  await Promise.resolve()
  search = runtime.render(() => useSearch(options))
  assert.deepEqual(search.searchHighlight, { query: 'program', chapterId: 'c1', offset: 3 })

  runtime.render(() => useSearch({ ...options, visualActive: true }))
  search = runtime.render(() => useSearch({ ...options, visualActive: true }))
  assert.equal(search.searchHighlight, null)

  // 视觉模式内再次跳转：同样不能留下会在切回重排后复活的状态。
  search = runtime.render(() => useSearch({ ...options, visualActive: true }))
  assert.equal(search.searchHighlight, null)
  search.openSearchHit({ kind: 'text', bookId: 'b1', chapterId: 'c1', offset: 5 } as unknown as SearchHit, 'program')
  await Promise.resolve()
  await Promise.resolve()
  runtime.render(() => useSearch({ ...options, visualActive: true }))
  search = runtime.render(() => useSearch({ ...options, visualActive: true }))
  assert.equal(search.searchHighlight, null)

  search = runtime.render(() => useSearch(options))
  assert.equal(search.searchHighlight, null)
})
