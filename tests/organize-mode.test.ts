import test from 'node:test'
import assert from 'node:assert/strict'
import { ORGANIZE_TABS, OrganizeView } from '../src/client/modules/organize/OrganizeView.ts'
import type { OrganizeTab } from '../src/client/modules/organize/OrganizeView.ts'
import { useReaderShortcuts } from '../src/client/modules/reader/use-reader-shortcuts.ts'
import { ORGANIZE_STYLES } from '../src/client/styles/organize.ts'
import { bindSearchRuntime, bindViewRuntime, collectNodes } from './support/search-runtime.ts'
import { collectText } from './support/vdom.ts'

const t = (key: string) => key

function render(tab: OrganizeTab, calls: Record<string, unknown>) {
  bindViewRuntime()
  return OrganizeView({
    t,
    tab,
    onTab: value => { calls.tab = value },
    onClose: () => { calls.closed = true },
    marksBody: 'MARKS',
    longNotesBody: 'LONG',
    libraryBody: 'LIBRARY',
  })
}

function bodyText(view: any): string {
  const body = collectNodes(view).find(node => node.props?.className === 'dsh-readpilot-organize-body')
  return collectText(body)
}

test('organize_view_switches_between_marks_long_notes_and_library', () => {
  const calls: Record<string, unknown> = {}
  const view = render('marks', calls)
  const segments = collectNodes(view).filter(node => node.props?.className === 'dsh-readpilot-segment')
  assert.deepEqual([...ORGANIZE_TABS], ['marks', 'long', 'library'])
  assert.deepEqual(segments.map(node => node.children[0]), ['notes', 'longNotes', 'library'])
  assert.deepEqual(segments.map(node => node.props['data-active']), ['true', 'false', 'false'])
  assert.equal(bodyText(view), 'MARKS')

  segments[1].props.onClick()
  assert.equal(calls.tab, 'long')
  assert.equal(bodyText(render('long', calls)), 'LONG')

  segments[2].props.onClick()
  assert.equal(calls.tab, 'library')
  assert.equal(bodyText(render('library', calls)), 'LIBRARY')
})

test('organize_view_returns_to_reading_from_its_own_header', () => {
  const calls: Record<string, unknown> = {}
  const view = render('library', calls)
  const nodes = collectNodes(view)
  const root = nodes.find(node => node.props?.className === 'dsh-readpilot-organize')
  assert.equal(root?.props.role, 'region')
  assert.equal(root?.props['aria-label'], 'organizeTitle')
  const close = nodes.find(node => node.props?.className === 'dsh-readpilot-secondary dsh-readpilot-organize-close')
  assert.ok(close, '整理态头部必须提供返回阅读入口')
  close!.props.onClick()
  assert.equal(calls.closed, true)
})

test('organize_overlay_covers_the_canvas_without_reflowing', () => {
  const rule = ORGANIZE_STYLES.match(/\.dsh-readpilot-organize\{[^}]*\}/)?.[0] ?? ''
  assert.ok(rule.includes('position:absolute'))
  assert.ok(rule.includes('inset:0'))
  assert.equal(rule.includes('grid-template-columns'), false)
})

function renderShortcuts(blocked: boolean, handlers: Array<(event: any) => void>): string[] {
  const calls: string[] = []
  bindSearchRuntime().render(() => useReaderShortcuts({
    screen: { kind: 'book' } as any,
    prefs: {
      scanOnly: false,
      effectiveMode: 'paged',
      immersive: false,
      setImmersive: () => { calls.push('immersive') },
    } as any,
    view: {
      visual: null,
      stepPdfPage: () => {},
      goEpubPage: () => {},
      textPager: { goPage: () => { calls.push('page') } },
    } as any,
    selection: null,
    setSelection: () => {},
    searchOpen: false,
    closeSearch: () => {},
    toggleSearch: () => { calls.push('search') },
    addBookmark: async () => { calls.push('bookmark') },
    openSettings: () => {},
    blocked,
  }))
  return calls
}

test('organize_mode_suspends_reader_shortcuts_while_open', () => {
  const host = globalThis as any
  const previous = host.window
  const handlers: Array<(event: any) => void> = []
  host.window = {
    addEventListener(type: string, handler: (event: any) => void) {
      if (type === 'keydown') handlers.push(handler)
    },
    removeEventListener(type: string, handler: (event: any) => void) {
      const index = handlers.indexOf(handler)
      if (type === 'keydown' && index >= 0) handlers.splice(index, 1)
    },
  }
  try {
    const blocked = renderShortcuts(true, handlers)
    assert.equal(handlers.length, 0, '整理态盖住正文时不能再翻页或加书签')
    const reading = renderShortcuts(false, handlers)
    assert.equal(handlers.length, 1)
    handlers[0]({ key: 'ArrowRight', preventDefault() {} })
    assert.deepEqual(reading, ['page'])
    assert.deepEqual(blocked, [])
  } finally {
    if (previous === undefined) delete host.window
    else host.window = previous
  }
})
