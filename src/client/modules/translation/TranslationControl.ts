import { h } from '../../runtime.ts'
import { ConfirmDialog } from '../common/ConfirmDialog.ts'
import type { TextFn } from '../../lib/types.ts'
import type { useReaderTranslation } from './use-reader-translation.ts'

interface TranslationControlProps {
  t: TextFn
  state: ReturnType<typeof useReaderTranslation>
  /** 正文内翻译不可用时只作为设置入口，指向设置抽屉的「阅读」分区。 */
  settingsOnly?: boolean
  onOpenSettings?: () => void
}

/** 阅读栏里的双语开关；目标语言、翻译源与清缓存都在设置抽屉里。 */
export function TranslationControl({ t, state, settingsOnly = false, onOpenSettings }: TranslationControlProps) {
  return h('div', { className: 'dsh-readpilot-translation-control' },
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-translation-toggle',
      'data-active': !settingsOnly && state.enabled ? 'true' : 'false',
      'aria-pressed': settingsOnly ? undefined : state.enabled,
      title: settingsOnly ? t('translationSettings') : t('translationHint'),
      onClick: settingsOnly ? onOpenSettings : state.toggleEnabled,
    }, settingsOnly ? t('translationShort') : state.pending ? `${t('translationShort')}…` : t('translationShort')),
    h(ConfirmDialog, {
      t,
      message: state.noticeOpen ? t('translationNotice') : '',
      title: t('translationConsentTitle'),
      confirmLabel: t('translationConsentAgree'),
      onConfirm: state.confirmNotice,
      onCancel: state.dismissNotice,
    }))
}
