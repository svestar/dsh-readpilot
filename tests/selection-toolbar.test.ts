import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { SelectionToolbar, presetMenuOpensAbove, quoteDraft } from '../src/client/modules/reader/SelectionNote.ts'

function setup() {
  const body = { id: 'document-body' }
  ;(globalThis as any).document = { body }
  const React = {
    createElement(type: any, props: any, ...children: any[]) {
      return { type, props: { ...(props ?? {}), children }, children }
    },
    useRef(initial: any) { return { current: initial } },
    useState(initial: any) { return [initial, () => {}] },
    useEffect() {},
    Component: class {},
  }
  const portals: Array<{ node: any; container: any }> = []
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') {
      return {
        createPortal(node: any, container: any) {
          portals.push({ node, container })
          return node
        },
      }
    }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    throw new Error(`unexpected require: ${name}`)
  })
  return { body, portals }
}

/** 有状态的最小 React harness：用于验证工具栏本地 state 在选区变化后的复位。 */
function setupStateful() {
  ;(globalThis as any).document = { body: { id: 'document-body' } }
  const refs: any[] = []
  const states: any[] = []
  let hookIndex = 0
  let effects: Array<() => void> = []
  const React = {
    createElement(type: any, props: any, ...children: any[]) {
      return { type, props: { ...(props ?? {}), children }, children }
    },
    useRef(initial: any) {
      const index = hookIndex++
      refs[index] ??= { current: initial }
      return refs[index]
    },
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
      return [states[index], (value: any) => {
        states[index] = typeof value === 'function' ? value(states[index]) : value
      }]
    },
    useEffect(fn: () => void) { effects.push(fn) },
    Component: class {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    throw new Error(`unexpected require: ${name}`)
  })
  return {
    render(selection: any) {
      hookIndex = 0
      effects = []
      const node = SelectionToolbar({
        t: (key: string) => key,
        selection,
        onAsk() {},
        onTranslate() {},
        onNote() {},
        onHighlight() {},
        presets: [{ id: 'p1', title: 'Preset 1', template: '{{text}}', builtin: false }],
        onPreset() {},
        onManagePresets() {},
      })
      for (const effect of effects) effect()
      return node
    },
  }
}

function findButton(node: any, label: string): any {
  if (node == null || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findButton(child, label)
      if (found) return found
    }
    return null
  }
  if (node.type === 'button' && collectText(node).includes(label)) return node
  return findButton(node.children, label)
}

test('selection_toolbar_resets_preset_menu_after_dismiss', () => {
  const { render } = setupStateful()
  const selection = { text: 'source', blockIndex: 0, offset: 0, x: 100, y: 120 }
  let node = render(selection)
  const toggle = findButton(node, 'presetAction')
  assert.ok(toggle)
  toggle.props.onClick()
  node = render(selection)
  assert.ok(hasClass(node, 'dsh-readpilot-preset-menu'))

  render(null)
  node = render(selection)
  assert.ok(findButton(node, 'presetAction'))
  assert.ok(!hasClass(node, 'dsh-readpilot-preset-menu'))
})

test('selection_toolbar_portals_menu_to_document_body', () => {
  const { body, portals } = setup()
  const element = SelectionToolbar({
    t: (key: string) => key,
    selection: { text: 'quote', blockIndex: 0, offset: 0, x: 100, y: 120 },
    onNote() {},
    onHighlight() {},
  })
  assert.equal(portals.length, 1)
  assert.equal(portals[0].container, body)
  assert.equal(portals[0].node, element)
  assert.equal(element.props.className, 'dsh-readpilot-selection')
})

test('selection_toolbar_renders_nothing_without_selection', () => {
  const { portals } = setup()
  const element = SelectionToolbar({
    t: (key: string) => key,
    selection: null,
    onNote() {},
    onHighlight() {},
  })
  assert.equal(element, null)
  assert.equal(portals.length, 0)
})

function collectText(node: any, result: string[] = []): string[] {
  if (node == null) return result
  if (typeof node === 'string' || typeof node === 'number') {
    result.push(String(node))
    return result
  }
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, result)
    return result
  }
  if (typeof node === 'object') collectText(node.children, result)
  return result
}

function hasClass(node: any, className: string): boolean {
  if (node == null || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some(child => hasClass(child, className))
  if (node.props?.className === className) return true
  return hasClass(node.children, className)
}

test('selection_toolbar_hides_note_and_highlight_for_translation', () => {
  setup()
  const element = SelectionToolbar({
    t: (key: string) => key,
    selection: { text: '译文', blockIndex: 0, offset: 0, x: 100, y: 120, translated: true },
    onAsk() {},
    onTranslate() {},
    onNote() {},
    onHighlight() {},
  })
  const content = collectText(element)
  assert.ok(content.includes('askCompanion'))
  assert.ok(content.includes('translateAction'))
  assert.ok(!content.includes('noteAction'))
  assert.ok(!hasClass(element, 'dsh-readpilot-selection-colors'))
})

test('selection_toolbar_keeps_note_and_highlight_for_source_text', () => {
  setup()
  const element = SelectionToolbar({
    t: (key: string) => key,
    selection: { text: 'source', blockIndex: 0, offset: 0, x: 100, y: 120 },
    onAsk() {},
    onTranslate() {},
    onNote() {},
    onHighlight() {},
  })
  const content = collectText(element)
  assert.ok(content.includes('noteAction'))
  assert.ok(hasClass(element, 'dsh-readpilot-selection-colors'))
})

test('quote_draft_prefixes_every_line_and_ends_with_a_blank_line', () => {
  assert.equal(quoteDraft('a\nb'), '> a\n> b\n\n')
  assert.equal(quoteDraft('single'), '> single\n\n')
})

test('preset_menu_flips_above_only_when_it_overflows_and_fits', () => {
  // 向下超出视口且上方放得下：向上展开。
  assert.equal(presetMenuOpensAbove({ bottom: 996, height: 200 }, 760, 1000), true)
  // 向下超出但上方放不下：保持向下，由菜单自身滚动。
  assert.equal(presetMenuOpensAbove({ bottom: 996, height: 200 }, 120, 1000), false)
  // 向下放得下：不翻转。
  assert.equal(presetMenuOpensAbove({ bottom: 600, height: 200 }, 400, 1000), false)
})

/** 工具栏宿主与菜单几何可控的最小 harness：用于验证菜单翻转方向接线。 */
function setupMenuFlip(geometry: { menuBottom: number; menuHeight: number; toolbarTop: number; innerHeight: number }) {
  ;(globalThis as any).document = { body: { id: 'document-body' } }
  ;(globalThis as any).window = {
    innerHeight: geometry.innerHeight,
    innerWidth: 1280,
    addEventListener() {},
    removeEventListener() {},
  }
  const menu = {
    getBoundingClientRect: () => ({
      top: geometry.menuBottom - geometry.menuHeight,
      bottom: geometry.menuBottom,
      height: geometry.menuHeight,
      width: 180,
    }),
  }
  const host = {
    querySelector: () => menu,
    getBoundingClientRect: () => ({ top: geometry.toolbarTop, bottom: geometry.toolbarTop + 26, height: 26, width: 320 }),
  }
  const states: any[] = []
  let hookIndex = 0
  let effects: Array<() => void> = []
  const React = {
    createElement(type: any, props: any, ...children: any[]) {
      return { type, props: { ...(props ?? {}), children }, children }
    },
    useRef() {
      hookIndex++
      return { current: host }
    },
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
      return [states[index], (value: any) => {
        states[index] = typeof value === 'function' ? value(states[index]) : value
      }]
    },
    useEffect(fn: () => void) { effects.push(fn) },
    Component: class {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    throw new Error(`unexpected require: ${name}`)
  })
  return {
    render(selection: any) {
      hookIndex = 0
      effects = []
      const node = SelectionToolbar({
        t: (key: string) => key,
        selection,
        onAsk() {},
        onTranslate() {},
        onNote() {},
        onHighlight() {},
        presets: [{ id: 'p1', title: 'Preset 1', template: '{{text}}', builtin: false }],
        onPreset() {},
        onManagePresets() {},
      })
      for (const effect of effects) effect()
      return node
    },
  }
}

function findMenu(node: any): any {
  if (node == null || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findMenu(child)
      if (found) return found
    }
    return null
  }
  if (node.props?.className === 'dsh-readpilot-preset-menu') return node
  return findMenu(node.children)
}

test('preset_menu_marks_above_when_the_toolbar_sits_at_the_viewport_bottom', () => {
  const { render } = setupMenuFlip({ menuBottom: 996, menuHeight: 200, toolbarTop: 760, innerHeight: 1000 })
  const selection = { text: 'source', blockIndex: 0, offset: 0, x: 100, y: 120 }
  let node = render(selection)
  findButton(node, 'presetAction').props.onClick()
  render(selection)
  node = render(selection)
  assert.equal(findMenu(node).props['data-above'], 'true')
})

test('preset_menu_stays_below_when_there_is_room', () => {
  const { render } = setupMenuFlip({ menuBottom: 600, menuHeight: 200, toolbarTop: 400, innerHeight: 1000 })
  const selection = { text: 'source', blockIndex: 0, offset: 0, x: 100, y: 120 }
  let node = render(selection)
  findButton(node, 'presetAction').props.onClick()
  render(selection)
  node = render(selection)
  assert.equal(findMenu(node).props['data-above'], 'false')
})


