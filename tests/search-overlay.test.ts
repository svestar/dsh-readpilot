import test from 'node:test'
import assert from 'node:assert/strict'
import { SearchMatchNav } from '../src/client/modules/notes/SearchMatchNav.ts'
import { useSearch } from '../src/client/modules/reader/use-search.ts'
import {
  applySearchHighlight,
  clearSearchHighlight,
  focusSearchMatch,
  searchMatchCount,
  searchMatchFocus,
} from '../src/client/modules/reader/search-highlight.ts'
import {
  publishSearchMatchNav,
  searchMatchNav,
  stepMatchOrdinal,
} from '../src/client/modules/reader/search-match-store.ts'
import { SHELL_CHAT_STYLES } from '../src/client/styles/shell-chat.ts'
import {
  bindSearchRuntime,
  bindViewRuntime,
  collectNodes,
  installHighlightApi,
  rangeText,
  setupContent,
} from './support/search-runtime.ts'
import type { CallRpc, Screen, SelectChapter } from '../src/client/lib/types.ts'

const CONTENT = '<p data-block-index="0">program one</p>'
  + '<p data-block-index="1">more Program here</p>'

function bookScreen(): Screen {
  return {
    kind: 'book',
    detail: { book: { id: 'b1' } },
    content: { chapterId: 'c1', title: 'One', blocks: [] },
  } as unknown as Screen
}

function searchOptions(overrides: Record<string, unknown> = {}) {
  return {
    call: (async () => ({})) as unknown as CallRpc,
    screen: bookScreen(),
    t: (key: string) => key,
    selectChapter: (async () => true) as SelectChapter,
    openLongNote: () => {},
    visualActive: false,
    ...overrides,
  }
}

/** 打开搜索会聚焦输入框，Node 里没有 requestAnimationFrame。 */
function installAnimationFrame(t: { after(run: () => void): void }): void {
  const host = globalThis as any
  const previous = host.requestAnimationFrame
  host.requestAnimationFrame = (callback: () => void) => {
    callback()
    return 1
  }
  host.cancelAnimationFrame = () => {}
  t.after(() => {
    if (previous === undefined) delete host.requestAnimationFrame
    else host.requestAnimationFrame = previous
  })
}

test('search_overlay_marks_every_match_and_focuses_one', (t) => {
  const api = installHighlightApi()
  t.after(() => {
    clearSearchHighlight()
    api.restore()
  })
  const container = setupContent(CONTENT)

  applySearchHighlight(container, 'program', null)
  assert.equal(searchMatchCount(), 2)
  assert.equal(searchMatchFocus(), -1)
  assert.deepEqual(
    (api.registry.get('dsh-readpilot-search')?.ranges ?? []).map(rangeText),
    ['program', 'Program'],
  )
  assert.equal(api.registry.has('dsh-readpilot-search-active'), false)

  assert.deepEqual(focusSearchMatch(1), { ordinal: 1, blockIndex: 1, blockOffset: 5 })
  assert.equal(searchMatchFocus(), 1)
  assert.deepEqual(
    (api.registry.get('dsh-readpilot-search-active')?.ranges ?? []).map(rangeText),
    ['Program'],
  )
  assert.deepEqual(
    (api.registry.get('dsh-readpilot-search')?.ranges ?? []).map(rangeText),
    ['program'],
  )
  assert.equal(focusSearchMatch(9), null)
})

test('search_overlay_focus_offset_counts_skipped_labels', (t) => {
  const api = installHighlightApi()
  t.after(() => {
    clearSearchHighlight()
    api.restore()
  })
  const container = setupContent(
    '<div data-block-index="0" class="dsh-readpilot-li">'
    + '<span class="dsh-readpilot-li-marker">1.</span><span>item program</span></div>',
  )

  applySearchHighlight(container, 'program', null)
  assert.equal(searchMatchCount(), 1)
  // 块内偏移按 textContent 计（含列表序号），跳转时的块内比例才对得上。
  assert.deepEqual(focusSearchMatch(0), { ordinal: 0, blockIndex: 0, blockOffset: 7 })
})

test('search_overlay_focus_is_dropped_when_highlight_clears', (t) => {
  const api = installHighlightApi()
  t.after(() => {
    clearSearchHighlight()
    api.restore()
  })
  const container = setupContent(CONTENT)

  applySearchHighlight(container, 'program', null)
  focusSearchMatch(1)
  clearSearchHighlight()
  assert.equal(searchMatchCount(), 0)
  assert.equal(searchMatchFocus(), -1)
  assert.equal(focusSearchMatch(0), null)

  applySearchHighlight(container, 'program', null)
  assert.equal(api.registry.has('dsh-readpilot-search-active'), false)
})

test('search_overlay_step_ordinal_wraps', () => {
  assert.equal(stepMatchOrdinal(-1, 0, 1), -1)
  assert.equal(stepMatchOrdinal(-1, 3, 1), 0)
  assert.equal(stepMatchOrdinal(-1, 3, -1), 2)
  assert.equal(stepMatchOrdinal(0, 3, 1), 1)
  assert.equal(stepMatchOrdinal(2, 3, 1), 0)
  assert.equal(stepMatchOrdinal(0, 3, -1), 2)
})

test('search_overlay_marks_hits_while_open', (t) => {
  installAnimationFrame(t)
  const runtime = bindSearchRuntime()
  const options = searchOptions()

  let search = runtime.render(() => useSearch(options))
  assert.equal(search.searchHighlight, null)
  search.setSearchOpen(true)
  search.setSearchQuery('  program  ')
  search = runtime.render(() => useSearch(options))
  search = runtime.render(() => useSearch(options))
  assert.deepEqual(search.searchHighlight, { query: 'program', chapterId: 'c1' })

  search.closeSearch()
  search = runtime.render(() => useSearch(options))
  assert.equal(search.searchHighlight, null)
  assert.equal(searchMatchNav()?.total, 0)
})

test('search_overlay_steps_through_page_matches', (t) => {
  const api = installHighlightApi()
  t.after(() => {
    clearSearchHighlight()
    publishSearchMatchNav(null)
    api.restore()
  })
  const container = setupContent(CONTENT)
  applySearchHighlight(container, 'program', null)

  const jumps: Array<{ bookId: string; chapterId: string; target: unknown }> = []
  const runtime = bindSearchRuntime()
  const options = searchOptions({
    selectChapter: (async (bookId: string, chapterId: string, target?: unknown) => {
      jumps.push({ bookId, chapterId, target })
      return true
    }) as SelectChapter,
  })

  // 第二次渲染让同步到的命中数发布到浮层。
  runtime.render(() => useSearch(options))
  runtime.render(() => useSearch(options))
  const first = searchMatchNav()
  assert.ok(first)
  assert.equal(first.total, 2)
  assert.equal(first.ordinal, -1)

  first.step(1)
  assert.deepEqual(jumps, [{
    bookId: 'b1',
    chapterId: 'c1',
    target: { blockIndex: 0, blockOffset: 0, flash: true },
  }])
  assert.equal(searchMatchFocus(), 0)

  runtime.render(() => useSearch(options))
  const second = searchMatchNav()
  assert.ok(second)
  assert.equal(second.ordinal, 0)
  second.step(1)
  assert.deepEqual(jumps[1].target, { blockIndex: 1, blockOffset: 5, flash: true })
  assert.equal(searchMatchFocus(), 1)
})

test('search_overlay_nav_counts_and_steps', () => {
  bindViewRuntime()
  const steps: number[] = []
  const nodes = collectNodes(SearchMatchNav({
    t: (key: string) => key,
    total: 3,
    ordinal: 1,
    onStep: delta => steps.push(delta),
  }))

  const count = nodes.find(node => node.props?.className === 'dsh-readpilot-search-count')
  assert.equal(count?.children[0], '2/3')
  const buttons = nodes.filter(node => node.type === 'button')
  assert.equal(buttons.length, 2)
  buttons[0].props.onClick()
  buttons[1].props.onClick()
  assert.deepEqual(steps, [-1, 1])

  const empty = collectNodes(SearchMatchNav({
    t: (key: string) => key,
    total: 0,
    ordinal: -1,
    onStep: () => {},
  }))
  assert.equal(
    empty.find(node => node.props?.className === 'dsh-readpilot-search-count')?.children[0],
    'searchNoChapterMatch',
  )
  assert.ok(empty.filter(node => node.type === 'button').every(node => node.props.disabled === true))
})

test('search_overlay_panel_stays_out_of_flow', () => {
  const rule = SHELL_CHAT_STYLES.match(/\.dsh-readpilot-search\{[^}]*\}/)?.[0] ?? ''
  assert.ok(rule.includes('position:fixed'))
  assert.equal(rule.includes('flex:none'), false)
  assert.equal(rule.includes('border-bottom'), false)
  assert.ok(SHELL_CHAT_STYLES.includes('.dsh-readpilot-search-host{display:contents}'))
  assert.ok(SHELL_CHAT_STYLES.includes('.dsh-readpilot-search-nav{'))
  assert.ok(SHELL_CHAT_STYLES.includes('.dsh-readpilot-search-count{'))
})
