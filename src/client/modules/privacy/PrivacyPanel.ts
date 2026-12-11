import { React, h } from '../../runtime.ts'
import type { TextFn } from '../../lib/types.ts'
import type { PrivacyClearTarget } from '../../../shared/contracts/privacy.ts'
import { PrivacyConfigForm } from './PrivacyConfigForm.ts'
import { IndexBuildView } from './IndexBuildView.ts'
import type { PrivacyController } from './use-privacy.ts'

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

export interface PrivacyPanelProps {
  t: TextFn
  privacy: PrivacyController
  /** 翻译同意记录在浏览器里；撤销后立即停止外发，下次翻译重新征求同意。 */
  translationConsent?: { consented: boolean; revoke(): void }
}

/** Lists outbound capabilities, consent, providers, caches and library indexing. */
export function PrivacyPanel({ t, privacy, translationConsent }: PrivacyPanelProps) {
  const [confirming, setConfirming] = React.useState(false)
  const [message, setMessage] = React.useState('')
  const state = privacy.state
  const semantic = state?.capabilities.find(item => item.id === 'semantic-search')
  const translation = state?.capabilities.find(item => item.id === 'translation')
  const ocr = state?.capabilities.find(item => item.id === 'ocr')
  const semanticEnabled = state?.semantic.enabled === true

  const clear = async (target: PrivacyClearTarget) => {
    const result = await privacy.clear(target)
    if (!result) return
    setMessage(`${t('privacyCleared')} · ${t('privacyTranslationCache')} ${result.translationEntries} · ${t('privacyIndexCache')} ${result.semanticBooks}`)
  }

  const enable = async () => {
    if (!semantic?.consentedAt) {
      setConfirming(true)
      return
    }
    await privacy.setSemantic(true)
  }

  const agree = async () => {
    await privacy.consent(true)
    await privacy.setSemantic(true)
    setConfirming(false)
  }

  const capabilityRow = (label: string, provider: string, scope: string, local: boolean) => h(
    'div',
    { className: 'dsh-readpilot-privacy-row' },
    h('strong', null, label),
    h('span', { className: 'dsh-readpilot-settings-hint' }, `${provider} · ${scope} · ${local ? t('privacyLocal') : t('privacyRemote')}`),
  )

  const scopeOf = (value: string | undefined) => {
    if (value === 'selected-or-visible-text') return t('privacyScopeSelectedOrVisible')
    if (value === 'requested-chapter-text') return t('privacyScopeRequestedChapters')
    if (value === 'page-images') return t('privacyScopePageImages')
    return ''
  }

  return h('section', { className: 'dsh-readpilot-backup' },
    h('h3', null, t('privacyTitle')),
    h('p', { className: 'dsh-readpilot-backup-hint' }, t('privacyHint')),
    !state
      ? h('p', { className: 'dsh-readpilot-settings-hint' }, privacy.busy ? t('loading') : t('privacyHint'))
      : h('div', { className: 'dsh-readpilot-privacy-list' },
        h('div', { className: 'dsh-readpilot-settings-section' },
          capabilityRow(
            t('privacyCapabilityTranslation'),
            translation?.provider ?? '',
            scopeOf(translation?.scope),
            translation?.local === true,
          ),
          h('p', { className: 'dsh-readpilot-settings-hint' }, t('privacyTranslationHint')),
          h('div', { className: 'dsh-readpilot-backup-actions' },
            h('span', { className: 'dsh-readpilot-settings-hint' },
              `${t('privacyTranslationCache')} ${state.caches.translationEntries}`),
            h('button', {
              type: 'button',
              className: 'dsh-readpilot-secondary',
              disabled: privacy.busy || state.caches.translationEntries === 0,
              onClick: () => void clear('translation'),
            }, t('privacyTranslationClear')),
            translationConsent?.consented
              ? h('button', {
                type: 'button',
                className: 'dsh-readpilot-secondary',
                onClick: () => translationConsent.revoke(),
              }, t('privacyTranslationRevoke'))
              : null)),
        h('div', { className: 'dsh-readpilot-settings-section' },
          capabilityRow(
            t('privacyCapabilitySemantic'),
            semantic?.provider || t('privacyUnavailable'),
            scopeOf(semantic?.scope),
            semantic?.local === true,
          ),
          h('p', { className: 'dsh-readpilot-backup-warning' }, t('privacySemanticExperimental')),
          h(PrivacyConfigForm, {
            t,
            semantic: state.semantic,
            busy: privacy.busy,
            onSave: privacy.setConfig,
          }),
          h('div', { className: 'dsh-readpilot-backup-actions' },
            h('button', {
              type: 'button',
              className: semanticEnabled ? 'dsh-readpilot-secondary' : 'dsh-readpilot-primary',
              disabled: privacy.busy || !state.semantic.configured,
              onClick: () => semanticEnabled ? void privacy.setSemantic(false) : void enable(),
            }, semanticEnabled ? t('privacySemanticDisable') : t('privacySemanticEnable')),
            semantic?.consentedAt
              ? h('button', {
                type: 'button',
                className: 'dsh-readpilot-secondary',
                disabled: privacy.busy,
                onClick: () => void privacy.consent(false),
              }, t('privacySemanticRevoke'))
              : null),
          semanticEnabled ? h('p', { className: 'dsh-readpilot-backup-warning' }, t('privacySemanticOn')) : null,
          confirming
            ? h('div', { className: 'dsh-readpilot-backup-warning' },
              h('p', null, t('privacySemanticConsentHint')),
              h('div', { className: 'dsh-readpilot-backup-actions' },
                h('button', {
                  type: 'button',
                  className: 'dsh-readpilot-primary',
                  disabled: privacy.busy,
                  onClick: () => void agree(),
                }, t('privacySemanticConsentAgree')),
                h('button', {
                  type: 'button',
                  className: 'dsh-readpilot-secondary',
                  onClick: () => setConfirming(false),
                }, t('privacySemanticConsentCancel'))))
            : null,
          h(IndexBuildView, {
            t,
            semantic: state.semantic,
            caches: state.caches,
            build: state.indexBuild,
            busy: privacy.busy,
            onStart: privacy.buildIndex,
            onCancel: privacy.cancelBuild,
          }),
          h('div', { className: 'dsh-readpilot-backup-actions' },
            h('span', { className: 'dsh-readpilot-settings-hint' },
              `${t('privacyIndexCache')} ${state.caches.semanticBooks} · ${formatBytes(state.caches.semanticBytes)}`),
            h('button', {
              type: 'button',
              className: 'dsh-readpilot-secondary',
              disabled: privacy.busy || state.caches.semanticBooks === 0,
              onClick: () => void clear('semantic'),
            }, t('privacyIndexClear')))),
        h('div', { className: 'dsh-readpilot-settings-section' },
          capabilityRow(t('privacyCapabilityOcr'), '', scopeOf(ocr?.scope), false),
          h('p', { className: 'dsh-readpilot-settings-hint' }, t('privacyUnavailable')))),
    message ? h('p', { className: 'dsh-readpilot-backup-result' }, message) : null,
    privacy.error ? h('p', { className: 'dsh-readpilot-backup-error' }, privacy.error) : null)
}