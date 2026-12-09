import { h } from '../../runtime.ts'
import { TRANSLATION_TARGETS } from '../../lib/translation-preferences.ts'
import type { TextFn } from '../../lib/types.ts'
import type { useReaderTranslation } from './use-reader-translation.ts'

interface TranslationSettingsProps {
  t: TextFn
  state: ReturnType<typeof useReaderTranslation>
}

/** 翻译设置分区：目标语言、翻译源、首次隐私说明与清缓存。 */
export function TranslationSettings({ t, state }: TranslationSettingsProps) {
  return h('section', { className: 'dsh-readpilot-settings-section' },
    h('div', { className: 'dsh-readpilot-settings-label' }, t('translationSettings')),
    h('label', { className: 'dsh-readpilot-settings-field' },
      h('span', null, t('translationTarget')),
      h('select', {
        value: state.targetLanguage,
        onChange: (event: any) => state.setTargetLanguage(event.target.value),
      }, TRANSLATION_TARGETS.map(target => h('option', { key: target.id, value: target.id }, target.label)))),
    h('label', { className: 'dsh-readpilot-settings-field' },
      h('span', null, t('translationProvider')),
      h('select', {
        value: state.provider,
        onChange: (event: any) => state.setProvider(event.target.value),
      },
      state.providers.providers.length
        ? state.providers.providers.map(provider => h('option', { key: provider.id, value: provider.id },
          `${provider.id === 'google'
            ? t('providerGoogle')
            : provider.id === 'bing'
              ? t('providerBing')
              : provider.id === 'deepseek-account'
                ? t('providerDeepseekAccount')
                : provider.id === 'deepseek-official'
                  ? t('providerDeepseekOfficial')
                  : provider.name}${provider.paid ? ` · ${t('translationPaid')}` : ''}`))
        : h('option', { value: state.provider }, state.provider))),
    state.noticeAcknowledged
      ? null
      : h('div', { className: 'dsh-readpilot-translation-notice' },
        h('span', null, t('translationNotice')),
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-note-jump',
          onClick: state.acknowledgeNotice,
        }, t('translationNoticeOk'))),
    state.panelError ? h('div', { className: 'dsh-readpilot-chat-error' }, state.panelError) : null,
    h('div', { className: 'dsh-readpilot-backup-actions' },
      h('button', {
        type: 'button',
        className: 'dsh-readpilot-note-jump',
        onClick: () => void state.clearCache(),
      }, t('translationClearCache'))))
}
