import test from 'node:test'
import assert from 'node:assert/strict'
import { ORGANIZE_TABS, OrganizeView } from '../src/client/modules/organize/OrganizeView.ts'
import type { OrganizeTab } from '../src/client/modules/organize/OrganizeView.ts'
import { Header } from '../src/client/modules/reader/Header.ts'
import { useReaderShortcuts } from '../src/client/modules/reader/use-reader-shortcuts.ts'
import { ORGANIZE_STYLES } from '../src/client/styles/organize.ts'
import { SHELL_STYLES } from '../src/client/styles/shell.ts'
import { bindRuntime } from '../src/client/runtime.ts'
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

function headerProps(kind: 'book' | 'library', calls: string[] = []) {
  return {
    t,
    screen: { kind } as any,
    title: '书名',
    subtitle: '',
    onBack() { calls.push('back') },
    searchOpen: false,
    settingsOpen: false,
    onToggleSettings() { calls.push('settings') },
    openingWorkspace: false,
    onOpenWorkspace() { calls.push('workspace') },
    onToggleSearch() { calls.push('search') },
    onToggleChat() { calls.push('companion') },
    onToggleToc() { calls.push('toc') },
    onBookmark() { calls.push('bookmark') },
    onHelp() { calls.push('help') },
    onToggleImmersive() { calls.push('immersive') },
    organizeOpen: false,
    onToggleOrganize() { calls.push('organize') },
  }
}

/** 带状态的 React 替身：让「更多」菜单的开合与副作用清理在测试里可观察。 */
function bindHeaderRuntime() {
  const states: any[] = []
  let cursor = 0
  let effects: Array<() => void | (() => void)> = []
  let cleanups: Array<() => void> = []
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
    useEffect(run: () => void | (() => void)) { effects.push(run) },
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    throw new Error(`unexpected require: ${name}`)
  })
  return (props: any) => {
    cursor = 0
    effects = []
    const view = Header(props)
    for (const cleanup of cleanups) cleanup()
    cleanups = effects.map(run => run()).filter((cleanup): cleanup is () => void => typeof cleanup === 'function')
    return view
  }
}

/** 只记录监听器的 document 替身，菜单收起后监听必须摘干净。 */
function fakeDocument() {
  const listeners = new Map<string, Array<(event: any) => void>>()
  const host = globalThis as any
  const previous = host.document
  host.document = {
    addEventListener(type: string, listener: (event: any) => void) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
    removeEventListener(type: string, listener: (event: any) => void) {
      listeners.set(type, (listeners.get(type) ?? []).filter(item => item !== listener))
    },
  }
  return {
    count: (type: string) => listeners.get(type)?.length ?? 0,
    dispatch(type: string, event: any) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
    },
    restore() {
      if (previous === undefined) delete host.document
      else host.document = previous
    },
  }
}

function targetInsideMore(inside: boolean) {
  return {
    closest: (selector: string) => inside && selector === '.dsh-readpilot-more' ? {} : null,
  } as unknown as EventTarget
}

function buttonsOf(view: any) {
  return collectNodes(view).filter(node => node.type === 'button')
}

function menuOf(view: any) {
  return collectNodes(view).find(node => node.props?.className === 'dsh-readpilot-more-menu')
}

function moreTrigger(view: any) {
  return buttonsOf(view).find(node => node.props['aria-label'] === 'more')
}

function bodyText(view: any): string {
  const body = collectNodes(view).find(node => node.props?.className === 'dsh-readpilot-organize-body')
  return collectText(body)
}

test('header_lays_out_flat_actions_and_more_menu', () => {
  const renderHeader = bindHeaderRuntime()
  const nodes = collectNodes(renderHeader(headerProps('book')))
  const actions = nodes.find(node => node.props?.className === 'dsh-readpilot-header-actions')
  const buttons = buttonsOf(actions)
  assert.deepEqual(buttons.map(node => node.props['aria-label']), [
    'openWorkspace', 'search', 'companion', 'bookmark', 'toc', 'immersive', 'more',
  ])
  assert.ok(buttons.every(node => node.props.title === node.props['aria-label']), '顶栏按钮都要有 title 与 aria-label')
  assert.ok(buttons.every(node => node.props.className === 'dsh-readpilot-icon-btn'
    || node.props.className === 'dsh-readpilot-icon-btn dsh-readpilot-header-nav'), '顶栏按钮统一无边框样式')
  assert.equal(buttons[0].props.className, 'dsh-readpilot-icon-btn dsh-readpilot-header-nav', '工作区是跳转入口，样式与其余按钮区分')
  assert.deepEqual(buttons.map(node => collectText(node)), [
    'openWorkspace', 'search', 'companion', 'bookmark', 'toc', 'immersiveShort', 'more',
  ])
  assert.equal(nodes.filter(node => node.props?.className === 'dsh-readpilot-header-group').length, 0, '顶栏不再分组')
  const icons = collectNodes(actions).filter(node => node.type === 'svg')
  assert.equal(icons.length, buttons.length + 1, '每个按钮都带图标，工作区多一个跳转箭头')
  assert.ok(icons.every(node => node.props.fill === 'none' && node.props.stroke === 'currentColor'), '顶栏图标统一线性风格')

  const library = collectNodes(renderHeader(headerProps('library')))
  const libraryActions = library.find(node => node.props?.className === 'dsh-readpilot-header-actions')
  assert.deepEqual(buttonsOf(libraryActions).map(node => node.props['aria-label']), ['helpTitle', 'settings'], '书库页直接列出帮助与设置')
  assert.equal(menuOf(library), undefined, '书库页没有「更多」菜单')

  const row = SHELL_STYLES.match(/\.dsh-readpilot-header-actions\{[^}]*\}/)?.[0] ?? ''
  assert.ok(row.includes('gap:8px'), '动作区统一 8px 间距')
  const hit = SHELL_STYLES.match(/\.dsh-readpilot-header \.dsh-readpilot-icon-btn\{[^}]*\}/)?.[0] ?? ''
  assert.ok(hit.includes('min-width:32px'))
  assert.ok(hit.includes('height:var(--rp-control-md)'))
  assert.ok(SHELL_STYLES.includes('.dsh-readpilot-header-label{display:none}'), '窄屏只隐藏文字标签')
  const headerRules = SHELL_STYLES.split('\n').filter(line => line.includes('dsh-readpilot-header'))
  assert.equal(headerRules.some(line => line.includes('border-left')), false, '顶栏不再有竖分隔线')
  assert.equal(SHELL_STYLES.includes('dsh-readpilot-header-group'), false, '分组样式已清理')
  assert.equal(SHELL_STYLES.includes('dsh-readpilot-workspace-btn'), false, '旧的分组边框样式已清理')
  const navRule = SHELL_STYLES.match(/\.dsh-readpilot-header \.dsh-readpilot-icon-btn\.dsh-readpilot-header-nav\{[^}]*\}/)?.[0] ?? ''
  assert.ok(navRule.includes('border-color:'), '跳转入口带可见边框')
  const menu = SHELL_STYLES.match(/\.dsh-readpilot-more-menu\{[^}]*\}/)?.[0] ?? ''
  assert.ok(menu.includes('position:absolute'), '菜单浮在按钮下方')
  assert.ok(menu.includes('right:0'), '菜单右对齐')
  assert.ok(menu.includes('top:calc(100% + 14px)'), '菜单落在顶栏底边之下，不挤占顶栏布局')
  const item = SHELL_STYLES.match(/\.dsh-readpilot-more-item\{[^}]*\}/)?.[0] ?? ''
  assert.ok(item.includes('min-height:var(--rp-control-md)'), '菜单项点击区不小于 32px')
})

test('header_more_menu_lists_three_entries', () => {
  const document = fakeDocument()
  try {
    const renderHeader = bindHeaderRuntime()
    const calls: string[] = []
    assert.equal(menuOf(renderHeader(headerProps('book', calls))), undefined, '默认收起')
    moreTrigger(renderHeader(headerProps('book', calls))).props.onClick()
    const menu = menuOf(renderHeader(headerProps('book', calls)))
    const items = buttonsOf(menu)
    assert.deepEqual(items.map(node => collectText(node)), ['helpTitle', 'organizeTitle', 'settings'])
    const icons = collectNodes(menu).filter(node => node.type === 'svg')
    assert.equal(icons.length, items.length, '菜单项带图标')
    assert.ok(icons.every(node => node.props.fill === 'none'), '设置等菜单图标同为线性风格')

    items[0].props.onClick()
    assert.deepEqual(calls, ['help'])
    assert.equal(menuOf(renderHeader(headerProps('book', calls))), undefined, '选择后关闭')

    moreTrigger(renderHeader(headerProps('book', calls))).props.onClick()
    const highlighted = buttonsOf(menuOf(renderHeader({ ...headerProps('book', calls), organizeOpen: true })))
    assert.equal(highlighted[1].props['data-active'], 'true', '整理态打开时菜单项高亮')

    const libraryCalls: string[] = []
    const libraryView = renderHeader(headerProps('library', libraryCalls))
    assert.equal(menuOf(libraryView), undefined, '书库页没有「更多」菜单')
    const libraryActions = collectNodes(libraryView).find(node => node.props?.className === 'dsh-readpilot-header-actions')
    const libraryItems = buttonsOf(libraryActions)
    assert.deepEqual(libraryItems.map(node => collectText(node)), ['helpTitle', 'settings'], '书库页直接列出帮助与设置')
    libraryItems[0].props.onClick()
    libraryItems[1].props.onClick()
    assert.deepEqual(libraryCalls, ['help', 'settings'])
  } finally {
    document.restore()
  }
})

test('header_more_menu_closes_on_outside_and_escape', () => {
  const document = fakeDocument()
  try {
    const renderHeader = bindHeaderRuntime()
    const calls: string[] = []
    const open = () => {
      moreTrigger(renderHeader(headerProps('book', calls))).props.onClick()
      return renderHeader(headerProps('book', calls))
    }
    assert.equal(document.count('pointerdown'), 0, '收起时不监听')
    open()
    assert.equal(document.count('pointerdown'), 1)
    assert.equal(document.count('keydown'), 1)

    document.dispatch('pointerdown', { target: targetInsideMore(true) })
    assert.ok(menuOf(renderHeader(headerProps('book', calls))), '菜单内点击不关闭')
    document.dispatch('pointerdown', { target: targetInsideMore(false) })
    assert.equal(menuOf(renderHeader(headerProps('book', calls))), undefined, '点击外部关闭')
    assert.equal(document.count('pointerdown'), 0, '关闭后摘掉监听')
    assert.equal(document.count('keydown'), 0)

    open()
    let prevented = false
    document.dispatch('keydown', { key: 'a', preventDefault() { prevented = true } })
    assert.ok(menuOf(renderHeader(headerProps('book', calls))), '非 Esc 不关闭')
    document.dispatch('keydown', { key: 'Escape', preventDefault() { prevented = true } })
    assert.ok(prevented, 'Esc 只关菜单，不落到阅读页按键')
    assert.equal(menuOf(renderHeader(headerProps('book', calls))), undefined, 'Esc 关闭')
  } finally {
    document.restore()
  }
})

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
