import { React, h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import { segmented } from '../companion/scope-control.ts'
import type { TextFn } from '../../lib/types.ts'

/** 设置抽屉的三个分区：阅读、伴读、数据与隐私。 */
export type SettingsPartition = 'reader' | 'companion' | 'privacy'

export const SETTINGS_PARTITIONS: readonly SettingsPartition[] = ['reader', 'companion', 'privacy']

const PARTITION_LABEL_KEYS: Record<SettingsPartition, string> = {
  reader: 'reading',
  companion: 'companion',
  privacy: 'settingsPartitionPrivacy',
}

interface SettingsDrawerProps {
  t: TextFn
  partition: SettingsPartition
  onPartition: (partition: SettingsPartition) => void
  onClose: () => void
  readerBody: any
  companionBody: any
  privacyBody: any
}

/**
 * 唯一的设置入口：侧边抽屉分阅读、伴读、数据与隐私三个分区。
 * 抽屉只占右侧一栏，正文保持可见，调整主题与字号时不用离开阅读位置。
 */
export function SettingsDrawer({
  t,
  partition,
  onPartition,
  onClose,
  readerBody,
  companionBody,
  privacyBody,
}: SettingsDrawerProps) {
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return h('div', {
    className: 'dsh-readpilot-settings-backdrop dsh-readpilot-drawer-backdrop',
    onMouseDown: (event: any) => {
      if (event.target === event.currentTarget) onClose()
    },
  },
  h('div', {
    className: 'dsh-readpilot-settings dsh-readpilot-settings-drawer',
    role: 'dialog',
    'aria-label': t('settings'),
    onMouseDown: (event: any) => event.stopPropagation(),
  },
  h('header', { className: 'dsh-readpilot-settings-head' },
    h('h3', null, t('settings')),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-icon-btn',
      title: t('close'),
      'aria-label': t('close'),
      onClick: onClose,
    }, h(Icon, { name: 'close' }))),
  h('div', { className: 'dsh-readpilot-settings-tabs' },
    segmented(
      SETTINGS_PARTITIONS.map(item => ({ value: item, label: t(PARTITION_LABEL_KEYS[item]) })),
      partition,
      false,
      value => onPartition(value as SettingsPartition),
    )),
  h('div', { className: 'dsh-readpilot-settings-body' },
    partition === 'reader' ? readerBody : partition === 'companion' ? companionBody : privacyBody)))
}
