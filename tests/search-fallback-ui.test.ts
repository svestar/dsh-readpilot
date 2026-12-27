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

test('search_ui_semantic_fallback_hint_requires_literal_mode', () => {
  const show = (mode: SearchResults['mode']) => renderPanel(tOf(zh), baseResults({
    mode, fallbackFrom: 'semantic', fallbackCause: 'unavailable', truncated: true,
  }))
  for (const mode of ['semantic', 'hybrid'] as const) {
    const text = show(mode)
    assert.ok(text.includes(zh.searchProviderFallback))
    assert.equal(text.includes(zh.searchSemanticFallback), false)
  }
  assert.ok(show('literal').includes(zh.searchSemanticFallback))
})

test('search_ui_fallback_hint_matches_source', () => {
  const zhT = tOf(zh)
  for (const from of ['semantic', 'hybrid']) {
    const text = renderPanel(zhT, baseResults({ fallbackFrom: from, fallbackCause: 'unavailable', truncated: true }))
    assert.ok(text.includes(zh.searchSemanticFallback))
    assert.equal(text.includes(zh.searchProviderFallback), false)
  }
  const custom = renderPanel(zhT, baseResults({
    provider: 'literal',
    mode: 'literal',
    fallbackFrom: 'composite',
    fallbackCause: 'unavailable',
    truncated: true,
  }))
  assert.ok(custom.includes(zh.searchProviderFallback))
  assert.equal(custom.includes(zh.searchSemanticFallback), false)
  assert.equal(custom.includes('语义检索'), false)
  const customEn = renderPanel(tOf(en), baseResults({
    provider: 'literal',
    mode: 'literal',
    fallbackFrom: 'composite',
    fallbackCause: 'unavailable',
    truncated: true,
  }))
  assert.ok(customEn.includes(en.searchProviderFallback))
  assert.equal(customEn.includes(en.searchSemanticFallback), false)
  assert.equal(customEn.includes('Semantic search'), false)
  for (const locale of [zh, en]) {
    assert.equal(/不可用|unavailable/i.test(locale.searchProviderFallback), false)
  }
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

test('search_ui_custom_semantic_name_uses_generic_fallback_hint', async () => {
  for (const name of ['semantic', 'hybrid'] as const) {
    for (const [locale, t] of [[zh, tOf(zh)], [en, tOf(en)]] as const) {
      const text = renderPanel(t, baseResults({
        provider: name,
        mode: name,
        fallbackFrom: name,
        fallbackCause: 'partial',
        truncated: true,
      }))
      assert.ok(text.includes(locale.searchProviderFallback))
      assert.equal(text.includes(locale.searchSemanticFallback), false)
    }
  }
  const renamed = renderPanel(tOf(zh), baseResults({
    provider: 'custom',
    mode: 'literal',
    fallbackFrom: 'semantic',
    fallbackCause: 'partial',
    truncated: true,
  }))
  assert.ok(renamed.includes(zh.searchProviderFallback))
  assert.equal(renamed.includes(zh.searchSemanticFallback), false)
  const call: CallRpc = async () => ({
    matches: [],
    truncated: true,
    booksScanned: 1,
    booksTotal: 1,
    unreadable: false,
    provider: 'semantic',
    mode: 'semantic',
    fallback: { from: 'semantic', reason: 'partial', cause: 'partial' },
  })
  const result = await fetchSearchResults(call, {
    bookId: 'b1',
    query: '目标',
    targets: ['text'],
    limit: 20,
  })
  assert.deepEqual(
    [result.provider, result.mode, result.fallbackFrom, result.fallbackCause],
    ['semantic', 'semantic', 'semantic', 'partial'],
  )
  const fetched = renderPanel(tOf(zh), result)
  assert.ok(fetched.includes(zh.searchProviderFallback))
  assert.equal(fetched.includes(zh.searchSemanticFallback), false)
})

test('search_ui_only_reports_semantic_fallback_when_text_mode_is_literal', () => {
  for (const mode of ['semantic', 'hybrid'] as const) {
    const unavailable = renderPanel(tOf(zh), baseResults({
      provider: 'literal', mode: 'literal', fallbackFrom: mode, fallbackCause: 'unavailable', truncated: true,
    }))
    assert.ok(unavailable.includes(zh.searchSemanticFallback))
    assert.equal(unavailable.includes(zh.searchProviderFallback), false)
    const retained = renderPanel(tOf(en), baseResults({
      provider: 'composite', mode, fallbackFrom: mode, fallbackCause: 'unavailable', truncated: true,
    }))
    assert.ok(retained.includes(en.searchProviderFallback))
    assert.equal(retained.includes(en.searchSemanticFallback), false)
  }
})

test('search_ui_partial_fallback_uses_generic_hint', async () => {
  const call: CallRpc = async () => ({
    matches: [],
    truncated: true,
    booksScanned: 1,
    booksTotal: 1,
    unreadable: false,
    provider: 'literal',
    mode: 'literal',
    fallback: { from: 'semantic', reason: 'partial', cause: 'partial' },
  })
  const result = await fetchSearchResults(call, {
    bookId: 'b1',
    query: '目标',
    targets: ['text'],
    limit: 20,
  })
  assert.equal(result.fallbackCause, 'partial')
  for (const [locale, t] of [[zh, tOf(zh)], [en, tOf(en)]] as const) {
    const text = renderPanel(t, result)
    assert.ok(text.includes(locale.searchProviderFallback))
    assert.equal(text.includes(locale.searchSemanticFallback), false)
  }
})

test('search_ui_unavailable_fallback_keeps_semantic_hint', async () => {
  for (const from of ['semantic', 'hybrid']) {
    const call: CallRpc = async () => ({
      matches: [],
      truncated: true,
      booksScanned: 1,
      booksTotal: 1,
      unreadable: false,
      provider: 'literal',
      mode: 'literal',
      fallback: { from, reason: 'upstream 503', cause: 'unavailable' },
    })
    const result = await fetchSearchResults(call, {
      bookId: 'b1',
      query: '目标',
      targets: ['text'],
      limit: 20,
    })
    assert.deepEqual([result.fallbackFrom, result.fallbackCause], [from, 'unavailable'])
    for (const [locale, t] of [[zh, tOf(zh)], [en, tOf(en)]] as const) {
      const text = renderPanel(t, result)
      assert.ok(text.includes(locale.searchSemanticFallback))
      assert.equal(text.includes(locale.searchProviderFallback), false)
    }
  }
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
        fallback: { from: 'composite', reason: 'partial', cause: 'partial' },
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
  assert.equal(result.fallbackCause, 'partial')
})
