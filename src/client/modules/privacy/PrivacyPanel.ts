import { React, h } from '../../runtime.ts'
import type { TextFn } from '../../lib/types.ts'
import type { PrivacyCapability, PrivacyClearTarget } from '../../../shared/contracts/privacy.ts'
import { PrivacyConfigForm } from './PrivacyConfigForm.ts'
import { IndexBuildView } from './IndexBuildView.ts'
import type { PrivacyController } from './use-privacy.ts'

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

/** 翻译的同意与开关都记录在浏览器里；没有打开书时只能同意或取消同意。 */
export interface PrivacyTranslationControl {
  consented: boolean
  enabled: boolean
  bookOpen: boolean
  setEnabled(value: boolean): void
  grantConsent(): void
  revoke(): void
}

export interface PrivacyPanelProps {
  t: TextFn
  privacy: PrivacyController
  translation?: PrivacyTranslationControl
}

/** Lists outbound capabilities, consent, providers, caches and library indexing. */
export function PrivacyPanel({ t, privacy, translation }: PrivacyPanelProps) {
  const [confirming, setConfirming] = React.useState(false)
  const [translationConfirming, setTranslationConfirming] = React.useState(false)
  const [message, setMessage] = React.useState('')
  const [detailsOpen, setDetailsOpen] = React.useState(false)
  const state = privacy.state
  const semantic = state?.capabilities.find(item => item.id === 'semantic-search')
  const translationCapability = state?.capabilities.find(item => item.id === 'translation')
  const ocr = state?.capabilities.find(item => item.id === 'ocr')
  const semanticEnabled = state?.semantic.enabled === true
  const consented = translation?.consented === true
  // 配置与索引只在启用后默认展开；还没配置时必须先展开表单才能启用。
  const detailsExpanded = semanticEnabled || state?.semantic.configured === false || detailsOpen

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

  const enableTranslation = () => {
    if (consented) {
      translation?.setEnabled(true)
      return
    }
    setTranslationConfirming(true)
  }

  const agreeTranslation = () => {
    translation?.grantConsent()
    if (translation?.bookOpen) translation.setEnabled(true)
    setTranslationConfirming(false)
  }

  const translationActions = [
    translation && (!consented || translation.bookOpen)
      ? h('button', {
        key: 'toggle',
        type: 'button',
        className: translation.enabled ? 'dsh-readpilot-secondary' : 'dsh-readpilot-primary',
        onClick: () => (translation.enabled ? translation.setEnabled(false) : enableTranslation()),
      }, translation.enabled ? t('privacyTranslationDisable') : t('privacyTranslationEnable'))
      : null,
    consented
      ? h('button', {
        key: 'revoke',
        type: 'button',
        className: 'dsh-readpilot-secondary',
        onClick: () => translation?.revoke(),
      }, t('privacyTranslationRevoke'))
      : null,
  ].filter(Boolean)

  const scopeOf = (value: string | undefined) => {
    if (value === 'selected-or-visible-text') return t('privacyScopeSelectedOrVisible')
    if (value === 'requested-chapter-text') return t('privacyScopeRequestedChapters')
    if (value === 'page-images') return t('privacyScopePageImages')
    return ''
  }

  const metaOf = (provider: string, capability?: PrivacyCapability) => h('p', { className: 'dsh-readpilot-settings-hint' },
    [provider, scopeOf(capability?.scope), capability?.local === true ? t('privacyLocal') : t('privacyRemote')]
      .filter(Boolean).join(' · '))

  /** 能力卡片：标题行右侧给状态，重点操作紧跟说明，配置与缓存收进卡片内的次级区块。 */
  const card = (label: string, status: string, on: boolean, ...body: any[]) => h('section', { className: 'dsh-readpilot-privacy-card' },
    h('div', { className: 'dsh-readpilot-privacy-head' },
      h('strong', null, label),
      h('span', { className: 'dsh-readpilot-privacy-status', 'data-state': on ? 'on' : 'off' }, status)),
    ...body)

  const foot = (label: string, action: any) => h('div', { className: 'dsh-readpilot-privacy-foot' },
    h('span', { className: 'dsh-readpilot-settings-hint' }, label),
    action)

  return h('section', { className: 'dsh-readpilot-backup' },
    h('h3', null, t('privacyTitle')),
    h('p', { className: 'dsh-readpilot-backup-hint' }, t('privacyHint')),
    !state
      ? h('p', { className: 'dsh-readpilot-settings-hint' }, privacy.busy ? t('loading') : t('privacyHint'))
      : h('div', { className: 'dsh-readpilot-privacy-list' },
        card(
          t('privacyCapabilityTranslation'),
          consented ? t('privacyConsented') : t('privacyNotConsented'),
          consented,
          metaOf(translationCapability?.provider ?? '', translationCapability),
          h('p', { className: 'dsh-readpilot-settings-hint' }, t('privacyTranslationHint')),
          translationActions.length
            ? h('div', { className: 'dsh-readpilot-backup-actions' }, ...translationActions)
            : null,
          translationConfirming
            ? h('div', { className: 'dsh-readpilot-backup-warning' },
              h('p', null, t('translationNotice')),
              h('div', { className: 'dsh-readpilot-backup-actions' },
                h('button', {
                  type: 'button',
                  className: 'dsh-readpilot-primary',
                  onClick: agreeTranslation,
                }, t('translationConsentAgree')),
                h('button', {
                  type: 'button',
                  className: 'dsh-readpilot-secondary',
                  onClick: () => setTranslationConfirming(false),
                }, t('cancel'))))
            : null,
          foot(
            `${t('privacyTranslationCache')} ${state.caches.translationEntries}`,
            h('button', {
              type: 'button',
              className: 'dsh-readpilot-secondary',
              disabled: privacy.busy || state.caches.translationEntries === 0,
              onClick: () => void clear('translation'),
            }, t('privacyTranslationClear')))),
        card(
          t('privacyCapabilitySemantic'),
          semanticEnabled ? t('privacyEnabled') : t('privacyDisabled'),
          semanticEnabled,
          metaOf(semantic?.provider || t('privacyUnavailable'), semantic),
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
          h('p', { className: 'dsh-readpilot-settings-hint' }, t('privacySemanticExperimental')),
          h('details', {
            className: 'dsh-readpilot-privacy-details',
            open: detailsExpanded,
            onToggle: (event: any) => setDetailsOpen(event.currentTarget.open === true),
          },
          h('summary', null, t('privacySemanticDetails')),
          h('div', { className: 'dsh-readpilot-privacy-sub' },
            h(PrivacyConfigForm, {
              t,
              semantic: state.semantic,
              busy: privacy.busy,
              onSave: privacy.setConfig,
            })),
          h('div', { className: 'dsh-readpilot-privacy-sub' },
            h(IndexBuildView, {
              t,
              semantic: state.semantic,
              caches: state.caches,
              build: state.indexBuild,
              busy: privacy.busy,
              onStart: privacy.buildIndex,
              onCancel: privacy.cancelBuild,
            }))),
          foot(
            `${t('privacyIndexCache')} ${state.caches.semanticBooks} · ${formatBytes(state.caches.semanticBytes)}`,
            h('button', {
              type: 'button',
              className: 'dsh-readpilot-secondary',
              disabled: privacy.busy || state.caches.semanticBooks === 0,
              onClick: () => void clear('semantic'),
            }, t('privacyIndexClear')))),
        // OCR 还没上线：宿主标记不可用时不出卡片，上线后自动出现。
        ocr?.available === true
          ? card(
            t('privacyCapabilityOcr'),
            t('privacyDisabled'),
            false,
            metaOf(ocr.provider, ocr))
          : null),
    message ? h('p', { className: 'dsh-readpilot-backup-result' }, message) : null,
    privacy.error ? h('p', { className: 'dsh-readpilot-backup-error' }, privacy.error) : null)
}
