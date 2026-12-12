import { h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import { roleSourceLabel } from './role-source.ts'
import { presetLabel } from './context-scope.ts'
import type { CompanionFeatureSummary, TextFn } from '../../lib/types.ts'

/** 伴读面板里可以就地打开的内容面板。 */
export type CompanionPanel = 'notes' | 'long' | 'memory' | 'role'

/** 状态还没加载出来时胶囊显示的占位。 */
const UNKNOWN = '…'

interface ConversationContextProps {
  t: TextFn
  summary: CompanionFeatureSummary
  onOpen: (panel: CompanionPanel) => void
  onOpenSettings: () => void
}

interface Capsule {
  key: string
  label: string
  text: string
  open: () => void
  openLabel: string
}

/** 这次提问带了什么：笔记、记忆、角色三枚胶囊，整颗点击打开对应面板，开关在面板顶部。 */
export function ConversationContext({ t, summary, onOpen, onOpenSettings }: ConversationContextProps) {
  const capsules: Capsule[] = [
    {
      key: 'notes',
      label: t('featureNotes'),
      text: summary.notes === undefined
        ? UNKNOWN
        : summary.notes ? t('memoryEffectiveOn') : t('memoryEffectiveOff'),
      open: () => onOpen('notes'),
      openLabel: t('contextOpenNotes'),
    },
    {
      key: 'memory',
      label: t('featureMemory'),
      text: summary.memory === undefined ? UNKNOWN : presetLabel(t, summary.memory),
      open: () => onOpen('memory'),
      openLabel: t('contextOpenMemory'),
    },
    {
      key: 'role',
      label: t('featureRole'),
      text: summary.role ? roleSourceLabel(t, summary.role) : UNKNOWN,
      open: () => onOpen('role'),
      openLabel: t('contextOpenRole'),
    },
  ]
  return h('div', { className: 'dsh-readpilot-chat-summary' },
    capsules.map(capsule => h('button', {
      key: capsule.key,
      type: 'button',
      className: 'dsh-readpilot-context-capsule',
      title: capsule.openLabel,
      onClick: capsule.open,
    },
    h('span', { className: 'dsh-readpilot-context-capsule-name' }, capsule.label),
    h('span', { className: 'dsh-readpilot-context-capsule-state' }, capsule.text),
    h(Icon, { name: 'chevron-right' }))),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-icon-action dsh-readpilot-chat-summary-settings',
      title: t('companionSettingsOpen'),
      'aria-label': t('companionSettingsOpen'),
      onClick: onOpenSettings,
    }, h(Icon, { name: 'settings' })))
}
