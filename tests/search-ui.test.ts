import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { createSearchRequestGate, fetchSearchResults, groupSearchHits, searchResultHintKeys, toggleSearchTarget } from '../src/client/modules/notes/search-results.ts'
import { SearchPanel } from '../src/client/modules/notes/SearchPanelView.ts'
import type { SearchHit } from '../src/shared/contracts/search.ts'
import type { CallRpc } from '../src/client/types.ts'

const textHit: SearchHit = {
  kind: 'text',
  bookId: 'b1',
  bookTitle: 'Book',
  chapterId: 'c1',
  chapterTitle: 'One',
  offset: 1,
  snippet: '正文片段',
  locator: 'b1:c1:1',
  jumpUrl: '/jump',
  source: { location: { bookId: 'b1', chapterId: 'c1', offset: 1 }, bookTitle: 'Book' },
}

const annotationHit: SearchHit = {
  kind: 'annotation',
  noteId: 'n1',
  noteKind: 'annotation',
  bookId: 'b1',
  bookTitle: 'Book',
  chapterId: 'c1',
  chapterTitle: 'One',
  quote: '原文',
  note: '批注',
  snippet: '批注片段',
  source: { location: { bookId: 'b1', chapterId: 'c1', offset: 3 }, bookTitle: 'Book' },
}

const noteHit: SearchHit = {
  kind: 'note',
  noteId: 'n2',
  noteKind: 'topic',
  bookId: 'b1',
  bookTitle: 'Book',
  title: '主题笔记',
  path: 'notes/topic.md',
  snippet: '长笔记片段',
}

const metadataHit: SearchHit = {
  kind: 'metadata',
  bookId: 'b1',
  bookTitle: 'Book',
  field: 'author',
  value: '作者',
  snippet: '作者',
}

test('search_ui_groups_hits_in_target_order', () => {
  const groups = groupSearchHits([metadataHit, noteHit, textHit, annotationHit, textHit])
  assert.deepEqual(groups.map(group => group.target), ['text', 'annotations', 'notes', 'metadata'])
  assert.deepEqual(groups.map(group => group.hits.length), [2, 1, 1, 1])
})

test('search_ui_keeps_at_least_one_target_in_order', () => {
  assert.deepEqual(toggleSearchTarget(['text'], 'text'), ['text'])
  assert.deepEqual(toggleSearchTarget(['text'], 'metadata'), ['text', 'metadata'])
  assert.deepEqual(toggleSearchTarget(['text', 'annotations'], 'text'), ['annotations'])
  assert.deepEqual(toggleSearchTarget(['notes'], 'annotations'), ['annotations', 'notes'])
})

test('search_ui_ignores_stale_requests', () => {
  const gate = createSearchRequestGate()
  const first = gate.begin()
  assert.equal(gate.isCurrent(first), true)
  const second = gate.begin()
  assert.equal(gate.isCurrent(first), false)
  assert.equal(gate.isCurrent(second), true)
  gate.invalidate()
  assert.equal(gate.isCurrent(second), false)
})

test('search_ui_separates_result_and_scan_truncation', () => {
  assert.deepEqual(
    searchResultHintKeys({ truncated: true, resultCapped: true, scanIncomplete: false }),
    ['searchAllTruncated'],
  )
  assert.deepEqual(
    searchResultHintKeys({ truncated: true, resultCapped: false, scanIncomplete: false }),
    ['searchTruncated'],
  )
  assert.deepEqual(
    searchResultHintKeys({ truncated: false, resultCapped: false, scanIncomplete: true }),
    ['searchScanIncomplete'],
  )
  assert.deepEqual(
    searchResultHintKeys({ truncated: true, resultCapped: true, scanIncomplete: true }),
    ['searchAllTruncated', 'searchScanIncomplete'],
  )
})

test('search_ui_fetches_each_target_and_merges_results', async () => {
  const calls: any[] = []
  const call: CallRpc = async (_endpoint, payload: any) => {
    calls.push(payload)
    if (payload.targets[0] === 'text') {
      return {
        matches: [textHit],
        truncated: true,
        booksScanned: 1,
        booksTotal: 3,
        unreadable: true,
        localTruncated: false,
        localSkipped: [],
      }
    }
    return {
      matches: [annotationHit],
      truncated: false,
      booksScanned: 2,
      booksTotal: 3,
      localBooksScanned: 2,
      localBooksTotal: 3,
      unreadable: false,
      localTruncated: true,
      localSkipped: [{ bookId: 'b1', bookTitle: 'Book', reason: 'notes-read-failed' }],
    }
  }

  const result = await fetchSearchResults(call, {
    bookId: 'b1',
    query: '关键词',
    targets: ['text', 'annotations'],
    limit: 20,
  })
  assert.deepEqual(calls.map(payload => payload.targets[0]), ['text', 'annotations'])
  assert.equal(result.query, '关键词')
  assert.deepEqual(result.matches.map(hit => hit.kind), ['text', 'annotation'])
  assert.equal(result.truncated, true)
  assert.equal(result.resultCapped, false)
  assert.equal(result.scanIncomplete, true)
  assert.equal(result.textBooksScanned, 1)
  assert.equal(result.textBooksTotal, 3)
  assert.equal(result.localBooksScanned, 2)
  assert.equal(result.localBooksTotal, 3)
  assert.equal(result.unreadable, true)
  assert.equal(result.localTruncated, true)
  assert.equal(result.localSkipped, 1)
})

test('search_ui_trims_query_for_requests_and_highlight', async () => {
  const calls: any[] = []
  const call: CallRpc = async (_endpoint, payload: any) => {
    calls.push(payload)
    return {
      matches: [],
      truncated: false,
      booksScanned: 1,
      booksTotal: 1,
      unreadable: false,
      localTruncated: false,
      localSkipped: [],
    }
  }
  const result = await fetchSearchResults(call, {
    bookId: 'b1',
    query: '  关键词  ',
    targets: ['text'],
    limit: 20,
  })
  assert.equal(calls[0].query, '关键词')
  assert.equal(result.query, '关键词')
})

test('search_ui_caps_merged_all_results', async () => {
  const manyText = Array.from({ length: 5000 }, (_, index) => ({ ...textHit, offset: index }))
  const call: CallRpc = async (_endpoint, payload: any) => {
    if (payload.targets[0] === 'text') {
      return {
        matches: manyText,
        truncated: true,
        booksScanned: 1,
        booksTotal: 1,
        unreadable: false,
        localTruncated: false,
        localSkipped: [],
      }
    }
    return {
      matches: [annotationHit],
      truncated: false,
      booksScanned: 1,
      booksTotal: 1,
      localBooksScanned: 1,
      localBooksTotal: 1,
      unreadable: false,
      localTruncated: false,
      localSkipped: [],
    }
  }

  const result = await fetchSearchResults(call, {
    bookId: 'b1',
    query: '关键词',
    targets: ['text', 'annotations'],
    limit: 0,
  })
  assert.equal(result.matches.length, 5000)
  assert.ok(result.matches.some(hit => hit.kind === 'annotation'))
  assert.equal(result.matches[0].kind, 'text')
  assert.equal(result.matches[result.matches.length - 1].kind, 'annotation')
  assert.equal(result.truncated, true)
  assert.equal(result.resultCapped, true)
  assert.equal(result.scanIncomplete, false)
})

test('search_ui_defaults_to_text_when_no_target_is_selected', async () => {
  const calls: any[] = []
  const call: CallRpc = async (_endpoint, payload: any) => {
    calls.push(payload)
    return {
      matches: [textHit],
      truncated: false,
      booksScanned: 1,
      booksTotal: 1,
      unreadable: false,
      localTruncated: false,
      localSkipped: [],
    }
  }

  const result = await fetchSearchResults(call, { bookId: 'b1', query: '关键词', targets: [], limit: 20 })
  assert.equal(calls[0].targets[0], 'text')
  assert.equal(result.matches.length, 1)
})

function setupSearchPanelRuntime() {
  const states: any[] = []
  const effectDeps = new Map<number, readonly unknown[] | undefined>()
  let cursor = 0
  let pending: Array<{ slot: number; run: () => void | (() => void); deps?: readonly unknown[] }> = []
  const React = {
    createElement(type: any, props: any, ...children: any[]) {
      return { type, props: { ...(props ?? {}), children }, children }
    },
    useState(initial: any) {
      const slot = cursor++
      if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial
      return [states[slot], (value: any) => {
        states[slot] = typeof value === 'function' ? value(states[slot]) : value
      }]
    },
    useEffect(run: any, deps?: readonly unknown[]) {
      pending.push({ slot: cursor++, run, deps })
    },
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') {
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
        const previous = effectDeps.get(effect.slot)
        const same = previous !== undefined && effect.deps !== undefined
          && previous.length === effect.deps.length
          && previous.every((item, index) => Object.is(item, effect.deps![index]))
        if (same) continue
        effect.run()
        effectDeps.set(effect.slot, effect.deps)
      }
      return value
    },
  }
}

function findNode(node: any, predicate: (node: any) => boolean): any {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findNode(child, predicate)
      if (found) return found
    }
    return null
  }
  if (predicate(node)) return node
  return findNode(node.children, predicate)
}

function findSearchResultButton(node: any): any {
  if (node == null || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findSearchResultButton(child)
      if (found) return found
    }
    return null
  }
  if (typeof node.type === 'function') return findSearchResultButton(node.type(node.props))
  if (node.type === 'button' && node.props?.className === 'dsh-readpilot-search-result') return node
  return findSearchResultButton(node.children)
}

test('search_ui_opens_hit_with_the_query_that_produced_results', () => {
  const runtime = setupSearchPanelRuntime()
  const opened: Array<{ hit: SearchHit; query: string }> = []
  const node = runtime.render(() => SearchPanel({
    t: (key: string) => key,
    open: true,
    screen: { kind: 'book', detail: { book: { id: 'b1' } } } as any,
    call: (async () => ({})) as unknown as CallRpc,
    searchInputRef: { current: null },
    searchQuery: 'foo',
    setSearchQuery: () => {},
    runSearch: () => {},
    searchBusy: false,
    onClose: () => {},
    searchError: '',
    searchResults: {
      query: 'program',
      matches: [textHit],
      truncated: false,
      resultCapped: false,
      scanIncomplete: false,
      provider: 'literal',
      mode: 'literal',
      textBooksScanned: 1,
      textBooksTotal: 1,
      localBooksScanned: 0,
      localBooksTotal: 0,
      unreadable: false,
      localTruncated: false,
      localSkipped: 0,
    },
    searchTargets: ['text'],
    toggleSearchTarget: () => {},
    semanticAssist: false,
    toggleSemanticAssist: () => {},
    openSearchHit: (hit, query) => {
      opened.push({ hit, query })
    },
  }))
  const button = findSearchResultButton(node)
  assert.ok(button)
  button.props.onClick()
  assert.deepEqual(opened, [{ hit: textHit, query: 'program' }])
})

test('search_ui_more_dialog_uses_result_query', () => {
  const runtime = setupSearchPanelRuntime()
  const props = {
    t: (key: string) => key,
    open: true,
    screen: { kind: 'book', detail: { book: { id: 'b1' } } } as any,
    call: (async () => ({})) as unknown as CallRpc,
    searchInputRef: { current: null },
    searchQuery: 'edited',
    setSearchQuery: () => {},
    runSearch: () => {},
    searchBusy: false,
    onClose: () => {},
    searchError: '',
    searchResults: {
      query: 'program',
      matches: [textHit],
      truncated: true,
      resultCapped: false,
      scanIncomplete: false,
      provider: 'literal',
      mode: 'literal',
      textBooksScanned: 1,
      textBooksTotal: 1,
      localBooksScanned: 0,
      localBooksTotal: 0,
      unreadable: false,
      localTruncated: false,
      localSkipped: 0,
    },
    searchTargets: ['text'] as any,
    toggleSearchTarget: () => {},
    semanticAssist: false,
    toggleSemanticAssist: () => {},
    openSearchHit: () => {},
  }
  let tree = runtime.render(() => SearchPanel(props as any))
  const more = findNode(tree, node => node.type === 'button'
    && String(node.props?.className).includes('dsh-readpilot-search-more'))
  assert.ok(more)
  more.props.onClick()
  tree = runtime.render(() => SearchPanel(props as any))
  const dialog = findNode(tree, node => node.type?.name === 'SearchAllDialog')
  assert.ok(dialog)
  assert.equal(dialog.props.query, 'program')
})
