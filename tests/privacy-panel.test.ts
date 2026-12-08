import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/client/runtime.ts'
import { PrivacyPanel } from '../src/client/modules/privacy/PrivacyPanel.ts'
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

function interactivePanel(controller: PrivacyController): { view(): any; render(): void } {
  const slots: any[] = []
  let cursor = 0
  let view: any = null
  const render = () => {
    cursor = 0
    view = PrivacyPanel({ t: key => key, privacy: controller })
  }
  const React = {
    createElement(type: any, attrs: any, ...children: any[]) {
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
    if (name === '@deepseek-ai/dsh-client-ui-primitives') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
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
    async clear() { calls.push('clear'); return null },
  }
}

const state = {
  capabilities: [
    { id: 'translation', available: true, provider: 'Bing 翻译', scope: 'selected-or-visible-text', local: false, consentedAt: null },
    { id: 'semantic-search', available: true, provider: 'mock-embed', scope: 'requested-chapter-text', local: true, consentedAt: null },
    { id: 'ocr', available: false, provider: '', scope: 'page-images', local: false, consentedAt: null },
  ],
  semantic: { configured: true, endpoint: 'http://127.0.0.1:9', model: 'mock-embed', enabled: false },
  caches: { translationEntries: 2, semanticBooks: 0, semanticBytes: 0 },
}

test('privacy_panel_lists_capabilities_and_clear_actions', () => {
  const calls: string[] = []
  const panel = interactivePanel(controllerWith(state, calls))
  const text = collectText(panel.view())
  assert.ok(text.includes('privacyCapabilityTranslation'))
  assert.ok(text.includes('privacyCapabilitySemantic'))
  assert.ok(text.includes('privacyCapabilityOcr'))
  assert.ok(text.includes('http://127.0.0.1:9'))
  assert.ok(text.includes('2'))
  assert.ok(button(panel.view(), 'privacyTranslationClear'))
  assert.ok(button(panel.view(), 'privacyIndexClear'))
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