import { h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import { roleSourceLabel } from './role-source.ts'
import type { CompanionFeatureSummary, NoteContextToggle, TextFn } from '../../lib/types.ts'
import type { MemoryState } from './use-memory.ts'
import type { RoleControlState } from './use-role.ts'

/** 伴读面板里可以就地打开的内容面板。 */
export type CompanionPanel = 'notes' | 'long' | 'memory' | 'role'

/** 状态还没加载出来时胶囊显示的占位。 */
const UNKNOWN = '…'

/** Inline gear keeps the mark centered instead of relying on the ⚙ glyph bearings. */
function GearIcon() {
  return h('svg', {
    width: 13,
    height: 13,
    viewBox: '0 0 24 24',
    'aria-hidden': true,
    style: { display: 'block' },
  },
  h('path', {
    d: 'M19.14 12.94a7.07 7.07 0 0 0 0-1.88l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7 7 0 0 0-1.62-.94l-.36-2.54a.5.5 0 0 0-.5-.42H9.11a.5.5 0 0 0-.5.42l-.36 2.54a7 7 0 0 0-1.62.94l-2.39-.96a.5.5 0 0 0-.61.22L1.71 8.8a.5.5 0 0 0 .12.64l2.03 1.58a7.07 7.07 0 0 0 0 1.88L1.83 14.5a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .61.22l2.39-.96a7 7 0 0 0 1.62.94l.36 2.54a.5.5 0 0 0 .5.42h3.78a.5.5 0 0 0 .5-.42l.36-2.54a7 7 0 0 0 1.62-.94l2.39.96a.5.5 0 0 0 .61-.22l1.92-3.32a.5.5 0 0 0-.12-.64ZM12 15.5A3.5 3.5 0 1 1 15.5 12 3.5 3.5 0 0 1 12 15.5Z',
    fill: 'currentColor',
  }))
}

/** 记忆上下文由读者卡与本书卡共同决定，关掉要两处一起关。 */
export async function switchMemory(memory: MemoryState, on: boolean): Promise<void> {
  if (on) {
    await memory.setMode('on')
    return
  }
  await memory.setMode('off')
  await memory.setBookState('off')
}

/** 角色生效需要全局开关与本书开关同时关闭才算回到默认身份。 */
export async function switchRole(role: RoleControlState, on: boolean): Promise<void> {
  if (on) {
    await role.setEnabled(true)
    return
  }
  await role.setBookEnabled(false)
  await role.setEnabled(false)
}

interface ConversationContextProps {
  t: TextFn
  summary: CompanionFeatureSummary
  noteContext: NoteContextToggle
  memory: MemoryState
  role: RoleControlState
  onOpen: (panel: CompanionPanel) => void
  onOpenSettings: () => void
}

interface Capsule {
  key: string
  label: string
  text: string
  on: boolean | undefined
  busy: boolean
  toggle: () => void
  open: () => void
  openLabel: string
}

/** 这次提问带了什么：笔记、记忆、角色三枚胶囊，就地开关并可打开对应面板。 */
export function ConversationContext({
  t,
  summary,
  noteContext,
  memory,
  role,
  onOpen,
  onOpenSettings,
}: ConversationContextProps) {
  const notesOn = summary.notes
  const memoryOn = summary.memory === undefined ? undefined : summary.memory !== 'off'
  const roleOn = summary.role === undefined ? undefined : summary.role !== 'default'
  const capsules: Capsule[] = [
    {
      key: 'notes',
      label: t('featureNotes'),
      text: notesOn === undefined ? UNKNOWN : notesOn ? t('memoryEffectiveOn') : t('memoryEffectiveOff'),
      on: notesOn,
      busy: noteContext.busy,
      toggle: () => { void noteContext.setBookState(notesOn ? 'off' : 'on') },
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
      busy: memory.busy || !memory.status,
      toggle: () => { void switchMemory(memory, !memoryOn) },
      open: () => onOpen('memory'),
      openLabel: t('contextOpenMemory'),
    },
    {
      key: 'role',
      label: t('featureRole'),
      text: summary.role ? roleSourceLabel(t, summary.role) : UNKNOWN,
      on: roleOn,
      busy: role.busy || !role.status,
      toggle: () => { void switchRole(role, !roleOn) },
      open: () => onOpen('role'),
      openLabel: t('contextOpenRole'),
    },
  ]
  return h('div', { className: 'dsh-readpilot-chat-summary' },
    capsules.map(capsule => h('div', {
      key: capsule.key,
      className: 'dsh-readpilot-context-capsule',
    },
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-chat-summary-chip',
      'data-state': capsule.on ? 'on' : 'off',
      'aria-pressed': capsule.on === true,
      disabled: capsule.busy || capsule.on === undefined,
      onClick: capsule.toggle,
    }, `${capsule.label} ${capsule.text}`),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-context-open',
      title: capsule.openLabel,
      'aria-label': capsule.openLabel,
      onClick: capsule.open,
    }, h(Icon, { name: 'chevron-right' })))),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-icon-action dsh-readpilot-chat-summary-settings',
      title: t('companionSettingsOpen'),
      'aria-label': t('companionSettingsOpen'),
      onClick: onOpenSettings,
    }, GearIcon()))
}
