import test from 'node:test'
import assert from 'node:assert/strict'
import { SETTINGS_PARTITIONS, SettingsDrawer } from '../src/client/modules/settings/SettingsDrawer.ts'
import type { SettingsPartition } from '../src/client/modules/settings/SettingsDrawer.ts'
import { TranslationSettings } from '../src/client/modules/translation/TranslationSettings.ts'
import { LongNotesDisplaySettings } from '../src/client/modules/notes/LongNotesDisplaySettings.ts'
import { SETTINGS_STYLES } from '../src/client/styles/settings.ts'
import { PANEL_STYLES } from '../src/client/styles/panel.ts'
import { SHELL_STYLES } from '../src/client/styles/shell.ts'
import { bindViewRuntime, collectNodes } from './support/search-runtime.ts'
import { collectText } from './support/vdom.ts'

const t = (key: string) => key

function renderDrawer(partition: SettingsPartition, calls: Record<string, unknown>) {
  bindViewRuntime()
  return SettingsDrawer({
    t,
    partition,
    onPartition: value => { calls.partition = value },
    onClose: () => { calls.closed = true },
    readerBody: 'READER',
    companionBody: 'COMPANION',
    privacyBody: 'PRIVACY',
  })
}

function bodyText(view: any): string {
  return collectText(collectNodes(view).find(node => node.props?.className === 'dsh-readpilot-settings-body'))
}

test('settings_drawer_switches_between_three_partitions', () => {
  const calls: Record<string, unknown> = {}
  const view = renderDrawer('reader', calls)
  const segments = collectNodes(view).filter(node => node.props?.className === 'dsh-readpilot-segment')
  const tabs = collectNodes(view).find(node => node.props?.className === 'dsh-readpilot-settings-tabs')
  assert.ok(tabs, '分区页签单独成行')
  assert.ok(tabs && collectNodes(tabs).some(node => node.props?.className === 'dsh-readpilot-segmented'), '页签在独立容器里')
  assert.ok(SETTINGS_STYLES.includes('.dsh-readpilot-settings-tabs{'), '页签行有独立样式')
  const tabsRule = SETTINGS_STYLES.match(/\.dsh-readpilot-settings-tabs\{[^}]*\}/)?.[0] ?? ''
  assert.ok(tabsRule.includes('border-bottom'), '页签行与设置项用分隔线区分')
  assert.deepEqual([...SETTINGS_PARTITIONS], ['reader', 'companion', 'privacy'])
  assert.deepEqual(segments.map(node => node.children[0]), ['reading', 'companion', 'settingsPartitionPrivacy'])
  assert.deepEqual(segments.map(node => node.props['data-active']), ['true', 'false', 'false'])
  assert.equal(bodyText(view), 'READER')

  segments[1].props.onClick()
  assert.equal(calls.partition, 'companion')
  assert.equal(bodyText(renderDrawer('companion', calls)), 'COMPANION')

  segments[2].props.onClick()
  assert.equal(calls.partition, 'privacy')
  assert.equal(bodyText(renderDrawer('privacy', calls)), 'PRIVACY')
})

test('settings_drawer_closes_from_its_header_and_backdrop', () => {
  const calls: Record<string, unknown> = {}
  const nodes = collectNodes(renderDrawer('privacy', calls))
  const panel = nodes.find(node => node.props?.className === 'dsh-readpilot-settings dsh-readpilot-settings-drawer')
  assert.equal(panel?.props.role, 'dialog')
  assert.equal(panel?.props['aria-label'], 'settings')
  const close = nodes.find(node => node.type === 'button' && node.props['aria-label'] === 'close')
  assert.ok(close, '抽屉必须提供关闭按钮')
  close!.props.onClick()
  assert.equal(calls.closed, true)

  const backdrop = nodes.find(node => node.props?.className === 'dsh-readpilot-settings-backdrop dsh-readpilot-drawer-backdrop')
  backdrop!.props.onMouseDown({ target: backdrop, currentTarget: backdrop })
  assert.equal(calls.closed, true)
})

test('settings_drawer_keeps_the_reading_surface_visible', () => {
  const drawer = SETTINGS_STYLES.match(/\.dsh-readpilot-settings-drawer\{[^}]*\}/)?.[0] ?? ''
  const backdrop = SETTINGS_STYLES.match(/\.dsh-readpilot-drawer-backdrop\{[^}]*\}/)?.[0] ?? ''
  assert.ok(drawer.includes('width:min(420px,100%)'), '抽屉只占右侧一栏')
  assert.ok(backdrop.includes('padding:0'), '抽屉贴边而不是浮在右上角')
})

test('settings_drawer_keeps_partitions_and_controls_airy', () => {
  const section = PANEL_STYLES.match(/\.dsh-readpilot-settings-section\{[^}]*\}/)?.[0] ?? ''
  assert.ok(section.includes('gap:var(--rp-space-5)'), '字段之间留 12px')
  assert.ok(section.includes('padding-top:var(--rp-space-6)'), '分区之间留 16px')
  assert.ok(section.includes('border-top:1px solid color-mix('), '分隔线保留但降低存在感')
  const hint = PANEL_STYLES.match(/\.dsh-readpilot-settings-hint\{[^}]*\}/)?.[0] ?? ''
  assert.ok(hint.includes('line-height:1.6'), '说明文字行高 1.6')
  const list = PANEL_STYLES.match(/\.dsh-readpilot-privacy-list\{[^}]*\}/)?.[0] ?? ''
  assert.ok(list.includes('gap:var(--rp-space-6)'), '隐私分区的分区留白与其它分区一致')
  const group = SETTINGS_STYLES.match(/\.dsh-readpilot-settings-group\{[^}]*\}/)?.[0] ?? ''
  assert.ok(group.includes('gap:var(--rp-space-6)'), '阅读与伴读分区的区块之间同样留 16px')
  const palette = PANEL_STYLES.match(/\.dsh-readpilot-settings-drawer \.dsh-readpilot-palette-select\{[^}]*\}/)?.[0] ?? ''
  assert.ok(palette.includes('height:var(--rp-control-md)'), '主题下拉与按钮同高')
  const field = SETTINGS_STYLES.match(/\.dsh-readpilot-settings-field\{[^}]*\}/)?.[0] ?? ''
  assert.ok(field.includes('gap:var(--rp-space-3)'), '翻译分区标签与下拉间距 8px')
  const select = SETTINGS_STYLES.match(/\.dsh-readpilot-settings-field select\{[^}]*\}/)?.[0] ?? ''
  assert.ok(select.includes('height:var(--rp-control-md)'), '翻译下拉与按钮同高')
  const backupField = SHELL_STYLES.match(/\.dsh-readpilot-settings-drawer \.dsh-readpilot-backup-field\{[^}]*\}/)?.[0] ?? ''
  assert.ok(backupField.includes('gap:var(--rp-space-3)'), '隐私表单标签与输入框间距 8px')
  const input = SHELL_STYLES.match(/\.dsh-readpilot-settings-drawer \.dsh-readpilot-backup-field>input\{[^}]*\}/)?.[0] ?? ''
  assert.ok(input.includes('height:var(--rp-control-md)'), '隐私表单输入框与按钮同高')
  const actions = SHELL_STYLES.match(/\.dsh-readpilot-backup-actions\{[^}]*\}/)?.[0] ?? ''
  assert.ok(actions.includes('flex-wrap:wrap'), '窄屏按钮行换行而不是挤压间距')
})

test('settings_drawer_reader_partition_holds_translation_and_long_notes_display', () => {
  bindViewRuntime()
  const translationCalls: Record<string, unknown> = {}
  const view = TranslationSettings({
    t,
    state: {
      targetLanguage: 'zh-CN',
      provider: 'bing',
      providers: { available: true, providers: [{ id: 'bing', name: 'Bing', paid: false }] },
      panelError: '',
      setTargetLanguage: (value: string) => { translationCalls.target = value },
      setProvider: (value: string) => { translationCalls.provider = value },
      clearCache: async () => { translationCalls.cache = true },
    } as any,
  })
  const nodes = collectNodes(view)
  const selects = nodes.filter(node => node.type === 'select')
  assert.equal(selects.length, 2)
  selects[0].props.onChange({ target: { value: 'en' } })
  selects[1].props.onChange({ target: { value: 'google' } })
  assert.equal(translationCalls.target, 'en')
  assert.equal(translationCalls.provider, 'google')
  assert.doesNotMatch(collectText(view), /translationNotice/, '隐私说明不放在设置里，只能在首次翻译时同意')

  const displayCalls: Record<string, unknown> = {}
  const display = collectNodes(LongNotesDisplaySettings({
    t,
    display: { exportTools: true },
    onChange: value => { displayCalls.display = value },
  }))
  const checkbox = display.find(node => node.type === 'input')
  assert.equal(checkbox?.props.checked, true)
  checkbox!.props.onChange()
  assert.deepEqual(displayCalls.display, { exportTools: false })
  const reset = display.find(node => node.type === 'button' && node.children[0] === 'longNotesShowAll')
  reset!.props.onClick()
  assert.deepEqual(displayCalls.display, { exportTools: true })
})
