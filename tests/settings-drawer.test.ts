import test from 'node:test'
import assert from 'node:assert/strict'
import { SETTINGS_PARTITIONS, SettingsDrawer } from '../src/client/modules/settings/SettingsDrawer.ts'
import type { SettingsPartition } from '../src/client/modules/settings/SettingsDrawer.ts'
import { TranslationSettings } from '../src/client/modules/translation/TranslationSettings.ts'
import { LongNotesDisplaySettings } from '../src/client/modules/notes/LongNotesDisplaySettings.ts'
import { SETTINGS_STYLES } from '../src/client/styles/settings.ts'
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

test('settings_drawer_reader_partition_holds_translation_and_long_notes_display', () => {
  bindViewRuntime()
  const translationCalls: Record<string, unknown> = {}
  const view = TranslationSettings({
    t,
    state: {
      targetLanguage: 'zh-CN',
      provider: 'bing',
      providers: { available: true, providers: [{ id: 'bing', name: 'Bing', paid: false }] },
      noticeAcknowledged: false,
      panelError: '',
      setTargetLanguage: (value: string) => { translationCalls.target = value },
      setProvider: (value: string) => { translationCalls.provider = value },
      acknowledgeNotice: () => { translationCalls.notice = true },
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
  assert.match(collectText(view), /translationNotice/)
  const notice = nodes.find(node => node.type === 'button' && node.children[0] === 'translationNoticeOk')
  notice!.props.onClick()
  assert.equal(translationCalls.notice, true)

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
