import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchSearchResults } from '../src/client/modules/notes/search-results.ts'
import { SearchPanel } from '../src/client/modules/notes/SearchPanelView.ts'
import { zh } from '../src/client/locale/zh.ts'
import { en } from '../src/client/locale/en.ts'
import { bindFakeRuntime } from './support/vdom.ts'
import type { CallRpc } from '../src/client/types.ts'
import type { SearchResults } from '../src/client/lib/types.ts'

function tOf(locale: Record<string, string>): (key: string) => string {
  return key => locale[key] ?? key
}

function baseResults(overrides: Partial<SearchResults> = {}): SearchResults {
  return {
    query: '目标',
    matches: [],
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
    ...overrides,
  }
}

function textOf(node: any): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node.type === 'function') return textOf(node.type(node.props))
  return textOf(node.children)
}

function renderPanel(t: (key: string) => string, results: SearchResults): string {
  bindFakeRuntime()
  return textOf(SearchPanel({
    t,
    open: true,
    screen: { kind: 'book', detail: { book: { id: 'b1' } } } as any,
    call: (async () => ({})) as unknown as CallRpc,
    searchInputRef: { current: null },
    searchQuery: results.query,
    setSearchQuery: () => {},
    runSearch: () => {},
    searchBusy: false,
    onClose: () => {},
    searchError: '',
    searchResults: results,
    searchTargets: ['text'],
    toggleSearchTarget: () => {},
    semanticAssist: false,
    toggleSemanticAssist: () => {},
    openSearchHit: () => {},
  }))
}

test('search_ui_fallback_hint_matches_source', () => {
  const zhT = tOf(zh)
  for (const from of ['semantic', 'hybrid']) {
    const text = renderPanel(zhT, baseResults({ fallbackFrom: from, truncated: true }))
    assert.ok(text.includes(zh.searchSemanticFallback))
    assert.equal(text.includes(zh.searchProviderFallback), false)
  }
  const custom = renderPanel(zhT, baseResults({ provider: 'composite', fallbackFrom: 'composite', truncated: true }))
  assert.ok(custom.includes(zh.searchProviderFallback))
  assert.equal(custom.includes(zh.searchSemanticFallback), false)
  assert.equal(custom.includes('语义检索'), false)
  const customEn = renderPanel(tOf(en), baseResults({ provider: 'composite', fallbackFrom: 'composite', truncated: true }))
  assert.ok(customEn.includes(en.searchProviderFallback))
  assert.equal(customEn.includes(en.searchSemanticFallback), false)
  assert.equal(customEn.includes('Semantic search'), false)
})

test('search_ui_unknown_provider_label_is_not_empty', () => {
  for (const [locale, t] of [[zh, tOf(zh)], [en, tOf(en)]] as const) {
    const text = renderPanel(t, baseResults({ provider: 'composite' }))
    assert.ok(text.includes(locale.searchProviderCustom))
    assert.ok(text.includes('composite'))
  }
  assert.equal(renderPanel(tOf(zh), baseResults({ provider: '' })).includes(zh.searchProviderCustom), false)
  assert.ok(renderPanel(tOf(zh), baseResults({ provider: 'literal' })).includes(zh.searchProviderLiteral))
})

test('search_ui_preserves_fallback_source', async () => {
  const call: CallRpc = async (_endpoint, payload: any) => {
    if (payload.targets[0] === 'text') {
      return {
        matches: [],
        truncated: true,
        booksScanned: 1,
        booksTotal: 1,
        unreadable: false,
        provider: 'composite',
        mode: 'literal',
        fallback: { from: 'composite', reason: 'partial' },
      }
    }
    return {
      matches: [],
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
    query: '目标',
    targets: ['text', 'annotations'],
    limit: 20,
  })
  assert.equal(result.provider, 'composite')
  assert.equal(result.fallbackFrom, 'composite')
})
