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

/** 记忆上下文由读者卡与本书卡共同决定：关闭两处一起关，开启回到全局开启且本书卡跟随全局。 */
export async function switchMemory(memory: MemoryState, on: boolean): Promise<void> {
  if (on) {
    await memory.setMode('on')
    await memory.setBookState('inherit')
    return
  }
  await memory.setMode('off')
  await memory.setBookState('off')
}

/** 角色关闭要两处一起关并记下生效来源；开启优先恢复它，那张卡已空时改用另一张有内容的卡。 */
export async function switchRole(role: RoleControlState, on: boolean): Promise<void> {
  if (!on) {
    const source = role.status?.effectiveSource
    if (source === 'book' || source === 'global') role.rememberSource(source)
    await role.setBookEnabled(false)
    await role.setEnabled(false)
    return
  }
  const hasBook = Boolean(role.status?.bookText.trim())
  const hasGlobal = Boolean(role.status?.globalText.trim())
  const preferred = role.rememberedSource() === 'global' ? 'global' : 'book'
  const useBook = preferred === 'book' ? hasBook : !hasGlobal && hasBook
  if (useBook) await role.setBookEnabled(true)
  else await role.setEnabled(true)
}

/** 两张角色卡都空白：没有任何来源可开，胶囊开关必须锁住而不是点了没反应。 */
function roleCardsBlank(status: RoleControlState['status']): boolean {
  return status !== null && !status.globalText.trim() && !status.bookText.trim()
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
  /** 没有可切换的内容时锁住开关并给出提示；打开按钮不受影响，仍可打开面板。 */
  locked?: boolean
  hint?: string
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
  const roleBlank = summary.role === 'default' && roleCardsBlank(role.status)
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
      text: summary.role ? (roleBlank ? t('roleCapsuleUnset') : roleSourceLabel(t, summary.role)) : UNKNOWN,
      on: roleOn,
      busy: role.busy || !role.status,
      locked: roleBlank,
      hint: roleBlank ? t('roleCapsuleUnsetHint') : undefined,
      toggle: () => { void switchRole(role, !roleOn) },
      open: () => onOpen('role'),
      openLabel: t('contextOpenRole'),
    },
  ]
  return h('div', { className: 'dsh-readpilot-chat-summary' },
    capsules.map(capsule => h('div', {
      key: capsule.key,
      className: 'dsh-readpilot-context-capsule',
      'data-state': capsule.on ? 'on' : 'off',
    },
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-chat-summary-chip',
      'data-state': capsule.on ? 'on' : 'off',
      'aria-pressed': capsule.on === true,
      title: capsule.hint,
      disabled: capsule.busy || capsule.on === undefined || capsule.locked === true,
      onClick: capsule.toggle,
    }, `${capsule.label} ${capsule.text}`),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-context-open',
      title: capsule.openLabel,
      'aria-label': capsule.openLabel,
      onClick: capsule.open,
    }, t('contextOpen'), h(Icon, { name: 'chevron-right' })))),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-icon-action dsh-readpilot-chat-summary-settings',
      title: t('companionSettingsOpen'),
      'aria-label': t('companionSettingsOpen'),
      onClick: onOpenSettings,
    }, h(Icon, { name: 'settings' })))
}
