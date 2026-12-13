import test from 'node:test'
import assert from 'node:assert/strict'
import { Header } from '../src/client/modules/reader/Header.ts'
import { SHELL_STYLES } from '../src/client/styles/shell.ts'
import { bindViewRuntime, collectNodes } from './support/search-runtime.ts'
import { collectText } from './support/vdom.ts'

const t = (key: string) => key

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
  }
}

function buttonsOf(view: any) {
  return collectNodes(view).filter(node => node.type === 'button')
}

function actionsOf(view: any) {
  return collectNodes(view).find(node => node.props?.className === 'dsh-readpilot-header-actions')
}

test('header_lists_flat_actions_with_help_and_settings', () => {
  bindViewRuntime()
  const calls: string[] = []
  const view = Header(headerProps('book', calls) as any)
  const buttons = buttonsOf(actionsOf(view))
  assert.deepEqual(buttons.map(node => node.props['aria-label']), [
    'openWorkspace', 'search', 'companion', 'bookmark', 'toc', 'immersive', 'helpTitle', 'settings',
  ])
  assert.deepEqual(buttons.map(node => collectText(node)), [
    'openWorkspace', 'search', 'companion', 'bookmark', 'toc', 'immersiveShort', 'helpTitle', 'settings',
  ])
  assert.ok(buttons.every(node => node.props.title === node.props['aria-label']), '顶栏按钮都要有 title 与 aria-label')
  assert.ok(buttons.every(node => node.props.className === 'dsh-readpilot-icon-btn'
    || node.props.className === 'dsh-readpilot-icon-btn dsh-readpilot-header-nav'), '顶栏按钮统一无边框样式')
  assert.equal(buttons[0].props.className, 'dsh-readpilot-icon-btn dsh-readpilot-header-nav', '工作区是跳转入口，样式与其余按钮区分')
  const icons = collectNodes(actionsOf(view)).filter(node => node.type === 'svg')
  assert.equal(icons.length, buttons.length + 1, '每个按钮都带图标，工作区多一个跳转箭头')
  assert.ok(icons.every(node => node.props.fill === 'none' && node.props.stroke === 'currentColor'), '顶栏图标统一线性风格')

  buttons[6].props.onClick()
  buttons[7].props.onClick()
  assert.deepEqual(calls, ['help', 'settings'], '帮助与设置是常驻入口，直接可点')
  assert.equal(collectNodes(view).some(node => node.props?.className === 'dsh-readpilot-more'), false, '顶栏不再有「更多」菜单')
})

test('header_keeps_help_and_settings_on_the_library_page', () => {
  bindViewRuntime()
  const calls: string[] = []
  const view = Header(headerProps('library', calls) as any)
  const buttons = buttonsOf(actionsOf(view))
  assert.deepEqual(buttons.map(node => node.props['aria-label']), ['helpTitle', 'settings'])
  assert.ok(buttons.every(node => node.props.className === 'dsh-readpilot-icon-btn'))
  buttons[0].props.onClick()
  buttons[1].props.onClick()
  assert.deepEqual(calls, ['help', 'settings'])
})

test('header_hides_search_and_bookmark_for_scanned_pdf', () => {
  bindViewRuntime()
  const view = Header({ ...headerProps('book'), scanOnly: true } as any)
  assert.deepEqual(buttonsOf(actionsOf(view)).map(node => node.props['aria-label']), [
    'openWorkspace', 'companion', 'toc', 'immersive', 'helpTitle', 'settings',
  ])
})

test('header_styles_stay_compact_and_border_free', () => {
  const row = SHELL_STYLES.match(/\.dsh-readpilot-header-actions\{[^}]*\}/)?.[0] ?? ''
  assert.ok(row.includes('gap:8px'), '动作区统一 8px 间距')
  const hit = SHELL_STYLES.match(/\.dsh-readpilot-header \.dsh-readpilot-icon-btn\{[^}]*\}/)?.[0] ?? ''
  assert.ok(hit.includes('min-width:32px'))
  assert.ok(hit.includes('height:var(--rp-control-md)'))
  assert.ok(SHELL_STYLES.includes('.dsh-readpilot-header-label{display:none}'), '窄屏只隐藏文字标签')
  const headerRules = SHELL_STYLES.split('\n').filter(line => line.includes('dsh-readpilot-header'))
  assert.equal(headerRules.some(line => line.includes('border-left')), false, '顶栏不再有竖分隔线')
  assert.equal(SHELL_STYLES.includes('dsh-readpilot-more'), false, '「更多」菜单样式已清理')
  const navRule = SHELL_STYLES.match(/\.dsh-readpilot-header \.dsh-readpilot-icon-btn\.dsh-readpilot-header-nav\{[^}]*\}/)?.[0] ?? ''
  assert.ok(navRule.includes('border-color:'), '跳转入口带可见边框')
})
