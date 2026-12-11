import { h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import { roleCardsBlank } from './context-controls.ts'
import { roleSourceLabel } from './role-source.ts'
import type { CompanionFeatureSummary, TextFn } from '../../lib/types.ts'
import type { RoleControlState } from './use-role.ts'

/** 伴读面板里可以就地打开的内容面板。 */
export type CompanionPanel = 'notes' | 'long' | 'memory' | 'role'

/** 状态还没加载出来时胶囊显示的占位。 */
const UNKNOWN = '…'

interface ConversationContextProps {
  t: TextFn
  summary: CompanionFeatureSummary
  role: RoleControlState
  onOpen: (panel: CompanionPanel) => void
  onOpenSettings: () => void
}

interface Capsule {
  key: string
  label: string
  text: string
  on: boolean | undefined
  open: () => void
  openLabel: string
}

/** 这次提问带了什么：笔记、记忆、角色三枚胶囊，整颗点击打开对应面板，开关在面板顶部。 */
export function ConversationContext({ t, summary, role, onOpen, onOpenSettings }: ConversationContextProps) {
  const notesOn = summary.notes
  const memoryOn = summary.memory === undefined ? undefined : summary.memory !== 'off'
  const roleOn = summary.role === undefined ? undefined : summary.role !== 'default'
  const roleBlank = summary.role === 'default' && roleCardsBlank(role.status)
  const capsules: Capsule[] = [
    {
      key: 'notes',
      label: t('featureNotes'),
      text: notesOn === undefined ? UNKNOWN : notesOn ? t('memoryEffectiveOn') : t('memoryEffectiveOff'),
      on: notesOn,
      open: () => onOpen('notes'),
      openLabel: t('contextOpenNotes'),
    },
    {
      key: 'memory',
      label: t('featureMemory'),
      text: summary.memory === undefined
        ? UNKNOWN
        : summary.memory === 'on'
          ? t('memoryEffectiveOn')
          : summary.memory === 'reader'
            ? t('memoryEffectiveReader')
            : t('memoryEffectiveOff'),
      on: memoryOn,
      open: () => onOpen('memory'),
      openLabel: t('contextOpenMemory'),
    },
    {
      key: 'role',
      label: t('featureRole'),
      text: summary.role ? (roleBlank ? t('roleCapsuleUnset') : roleSourceLabel(t, summary.role)) : UNKNOWN,
      on: roleOn,
      open: () => onOpen('role'),
      openLabel: t('contextOpenRole'),
    },
  ]
  return h('div', { className: 'dsh-readpilot-chat-summary' },
    capsules.map(capsule => h('button', {
      key: capsule.key,
      type: 'button',
      className: 'dsh-readpilot-context-capsule',
      'data-state': capsule.on ? 'on' : 'off',
      title: capsule.openLabel,
      onClick: capsule.open,
    }, `${capsule.label} ${capsule.text}`, h(Icon, { name: 'chevron-right' }))),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-icon-action dsh-readpilot-chat-summary-settings',
      title: t('companionSettingsOpen'),
      'aria-label': t('companionSettingsOpen'),
      onClick: onOpenSettings,
    }, h(Icon, { name: 'settings' })))
}
