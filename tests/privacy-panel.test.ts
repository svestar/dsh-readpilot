import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { PrivacyPanel } from '../src/client/modules/privacy/PrivacyPanel.ts'
import type { PrivacyTranslationControl } from '../src/client/modules/privacy/PrivacyPanel.ts'
import type { PrivacyController } from '../src/client/modules/privacy/use-privacy.ts'

function collectText(node: any): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(collectText).join('')
  return collectText(node.children)
}

function findAll(node: any, predicate: (node: any) => boolean, found: any[] = []): any[] {
  if (node == null || typeof node !== 'object') return found
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, predicate, found)
    return found
  }
  if (predicate(node)) found.push(node)
  return findAll(node.children, predicate, found)
}

function button(view: any, label: string): any {
  return findAll(view, node => node.type === 'button' && collectText(node) === label)[0]
}

/** 每个操作行与卡片底部行里的按钮文案；按钮都在行内才不会被列向弹性拉成全宽。 */
function actionRows(view: any): string[][] {
  return findAll(view, node => node.props?.className === 'dsh-readpilot-backup-actions'
    || node.props?.className === 'dsh-readpilot-privacy-foot')
    .map(row => findAll(row, node => node.type === 'button').map(collectText))
}

function statusChips(view: any): string[][] {
  return findAll(view, node => node.props?.className === 'dsh-readpilot-privacy-status')
    .map(node => [collectText(node), node.props['data-state']])
}

function translationControl(calls: string[], overrides: Partial<PrivacyTranslationControl> = {}): PrivacyTranslationControl {
  return {
    consented: false,
    enabled: false,
    bookOpen: true,
    setEnabled: value => { calls.push(`enabled:${value}`) },
    grantConsent: () => { calls.push('consent') },
    revoke: () => { calls.push('revoke') },
    ...overrides,
  }
}

function interactivePanel(
  controller: PrivacyController,
  translation?: PrivacyTranslationControl,
): { view(): any; render(): void } {
  const slots: any[] = []
  let cursor = 0
  let view: any = null
  const render = () => {
    cursor = 0
    view = PrivacyPanel({ t: key => key, privacy: controller, translation })
  }
  const React = {
    createElement(type: any, attrs: any, ...children: any[]) {
      if (typeof type === 'function') return type({ ...(attrs ?? {}), children })
      return { type, props: attrs ?? {}, children }
    },
    useState(initial: any) {
      const slot = cursor++
      if (slot >= slots.length) slots[slot] = typeof initial === 'function' ? initial() : initial
      return [slots[slot], (value: any) => {
        slots[slot] = typeof value === 'function' ? value(slots[slot]) : value
        render()
      }]
    },
    useEffect() {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    throw new Error(`unexpected require: ${name}`)
  })
  render()
  return { view: () => view, render }
}

function controllerWith(state: any, calls: string[]): PrivacyController {
  return {
    state,
    busy: false,
    error: '',
    async load() {},
    async consent(granted: boolean) { calls.push(`consent:${granted}`) },
    async setSemantic(enabled: boolean) { calls.push(`semantic:${enabled}`) },
    async setConfig(config: any) { calls.push(`config:${config.endpoint}|${config.model}|${config.apiKeyEnv}`) },
    async buildIndex() { calls.push('build') },
    async cancelBuild() { calls.push('cancel') },
    async clear() { calls.push('clear'); return null },
  }
}

const state = {
  capabilities: [
    { id: 'translation', available: true, provider: 'Bing 翻译', scope: 'selected-or-visible-text', local: false, consentedAt: null },
    { id: 'semantic-search', available: true, provider: 'mock-embed', scope: 'requested-chapter-text', local: true, consentedAt: null },
    { id: 'ocr', available: false, provider: '', scope: 'page-images', local: false, consentedAt: null },
  ],
  semantic: {
    configured: true,
    endpoint: 'http://127.0.0.1:9',
    endpointUrl: 'http://127.0.0.1:9/v1/embeddings',
    model: 'mock-embed',
    apiKeyEnv: '',
    enabled: false,
    totalBooks: 2,
  },
  caches: { translationEntries: 2, semanticBooks: 0, semanticBytes: 0 },
  indexBuild: {
    running: false,
    total: 0,
    done: 0,
    indexed: 0,
    skipped: 0,
    failed: 0,
    error: null,
    startedAt: null,
    finishedAt: null,
  },
}

test('privacy_panel_lists_capabilities_and_clear_actions', () => {
  const calls: string[] = []
  const panel = interactivePanel(controllerWith(state, calls))
  const text = collectText(panel.view())
  assert.ok(text.includes('privacyCapabilityTranslation'))
  assert.ok(text.includes('privacyCapabilitySemantic'))
  assert.ok(!text.includes('privacyCapabilityOcr'), '还没上线的能力不出卡片')
  assert.ok(findAll(panel.view(), node => node.type === 'input' && node.props.value === 'http://127.0.0.1:9/v1/embeddings')[0])
  assert.ok(text.includes('2'))
  assert.ok(button(panel.view(), 'privacyTranslationClear'))
  assert.ok(button(panel.view(), 'privacyIndexClear'))

  const withOcr = interactivePanel(controllerWith({
    ...state,
    capabilities: state.capabilities.map(item => item.id === 'ocr' ? { ...item, available: true } : item),
  }, []))
  assert.ok(collectText(withOcr.view()).includes('privacyCapabilityOcr'), '能力上线后卡片出现')
})

const consentedState = {
  ...state,
  capabilities: state.capabilities.map(item => item.id === 'semantic-search'
    ? { ...item, consentedAt: '2026-12-08T00:00:00.000Z' }
    : item),
  semantic: { ...state.semantic, enabled: true },
}

test('privacy_panel_asks_for_consent_before_enabling_semantic_search', async () => {
  const calls: string[] = []
  const panel = interactivePanel(controllerWith(state, calls))
  button(panel.view(), 'privacySemanticEnable').props.onClick()
  assert.ok(collectText(panel.view()).includes('privacySemanticConsentHint'))
  button(panel.view(), 'privacySemanticConsentAgree').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls, ['consent:true', 'semantic:true'])
})

test('privacy_panel_revokes_consent', async () => {
  const calls: string[] = []
  const panel = interactivePanel(controllerWith(consentedState, calls))
  assert.ok(button(panel.view(), 'privacySemanticDisable'))
  button(panel.view(), 'privacySemanticRevoke').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls, ['consent:false'])
})

test('privacy_panel_revokes_translation_consent', () => {
  const calls: string[] = []
  const panel = interactivePanel(controllerWith(state, calls), translationControl(calls, { consented: true }))
  button(panel.view(), 'privacyTranslationRevoke').props.onClick()
  assert.deepEqual(calls, ['revoke'])

  const pending = interactivePanel(controllerWith(state, []), translationControl([]))
  assert.equal(button(pending.view(), 'privacyTranslationRevoke'), undefined, '未同意时没有取消同意入口')
})

test('privacy_panel_enables_translation_after_consent', () => {
  const calls: string[] = []
  const panel = interactivePanel(controllerWith(state, []), translationControl(calls))
  button(panel.view(), 'privacyTranslationEnable').props.onClick()
  assert.ok(collectText(panel.view()).includes('translationNotice'), '未同意时先展示隐私说明')
  button(panel.view(), 'translationConsentAgree').props.onClick()
  assert.deepEqual(calls, ['consent', 'enabled:true'])

  const consented = interactivePanel(controllerWith(state, []), translationControl(calls, { consented: true }))
  button(consented.view(), 'privacyTranslationEnable').props.onClick()
  assert.deepEqual(calls.at(-1), 'enabled:true', '已同意时直接开启')

  const enabled = interactivePanel(controllerWith(state, []), translationControl(calls, { consented: true, enabled: true }))
  button(enabled.view(), 'privacyTranslationDisable').props.onClick()
  assert.deepEqual(calls.at(-1), 'enabled:false')

  const library = interactivePanel(controllerWith(state, []), translationControl([], { consented: true, bookOpen: false }))
  assert.equal(button(library.view(), 'privacyTranslationEnable'), undefined, '没有打开书时不提供开关')
  assert.ok(button(library.view(), 'privacyTranslationRevoke'))
})

test('privacy_panel_saves_provider_config', async () => {
  const calls: string[] = []
  const panel = interactivePanel(controllerWith(state, calls))
  const modelInput = findAll(panel.view(), node => node.type === 'input' && node.props.value === 'mock-embed')[0]
  assert.ok(modelInput)
  modelInput.props.onChange({ target: { value: 'new-model' } })
  button(panel.view(), 'privacyConfigSave').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls, ['config:http://127.0.0.1:9/v1/embeddings|new-model|'])
})

test('privacy_panel_starts_library_index_build', async () => {
  const calls: string[] = []
  const enabledState = { ...state, semantic: { ...state.semantic, enabled: true } }
  const panel = interactivePanel(controllerWith(enabledState, calls))
  button(panel.view(), 'privacyBuildStart').props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls, ['build'])
})

test('privacy_panel_groups_actions_into_rows', () => {
  const panel = interactivePanel(controllerWith(state, []))
  const rows = actionRows(panel.view())
  assert.deepEqual(rows, [
    ['privacyTranslationClear'],
    ['privacySemanticEnable'],
    ['privacyConfigSave'],
    ['privacyBuildStart'],
    ['privacyIndexClear'],
  ])
  assert.equal(
    findAll(panel.view(), node => node.type === 'button').length,
    rows.flat().length,
    '分区里的按钮都排在操作行或卡片底部行内，不再全宽上下堆叠',
  )

  button(panel.view(), 'privacySemanticEnable').props.onClick()
  assert.deepEqual(actionRows(panel.view())[2], ['privacySemanticConsentAgree', 'privacySemanticConsentCancel'])

  const consented = interactivePanel(controllerWith(consentedState, []))
  assert.deepEqual(actionRows(consented.view())[1], ['privacySemanticDisable', 'privacySemanticRevoke'])
})

test('privacy_panel_collapses_details_until_semantic_search_is_enabled', () => {
  const detailsOf = (view: any) => findAll(view, node => node.type === 'details')[0]

  const off = interactivePanel(controllerWith(state, []))
  assert.equal(detailsOf(off.view()).props.open, false, '已配置但未启用时默认折叠')

  detailsOf(off.view()).props.onToggle({ currentTarget: { open: true } })
  assert.equal(detailsOf(off.view()).props.open, true, '未启用时仍可手动展开')

  const unconfigured = interactivePanel(controllerWith({ ...state, semantic: { ...state.semantic, configured: false } }, []))
  assert.equal(detailsOf(unconfigured.view()).props.open, true, '未配置时先展开表单才能启用')

  const enabled = interactivePanel(controllerWith(consentedState, []))
  assert.equal(detailsOf(enabled.view()).props.open, true, '启用后展开')
})

test('privacy_panel_shows_capability_status', () => {
  const panel = interactivePanel(controllerWith(state, []), translationControl([], { consented: true }))
  assert.deepEqual(statusChips(panel.view()), [
    ['privacyConsented', 'on'],
    ['privacyDisabled', 'off'],
  ])

  const pending = interactivePanel(controllerWith(state, []), translationControl([]))
  assert.deepEqual(statusChips(pending.view())[0], ['privacyNotConsented', 'off'])

  const enabled = interactivePanel(controllerWith(consentedState, []))
  assert.deepEqual(statusChips(enabled.view())[1], ['privacyEnabled', 'on'])
})