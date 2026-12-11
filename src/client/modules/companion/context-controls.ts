import { h } from '../../runtime.ts'
import { segmented } from './scope-control.ts'
import type { NoteContextToggle, TextFn } from '../../lib/types.ts'
import type { MemoryState } from './use-memory.ts'
import type { RoleControlState } from './use-role.ts'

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

/** 两张角色卡都空白：没有任何来源可开，开关必须锁住而不是点了没反应。 */
export function roleCardsBlank(status: RoleControlState['status']): boolean {
  return status !== null && !status.globalText.trim() && !status.bookText.trim()
}

export interface ContextControls {
  notes: any
  memory: any
  role: any
}

/** 打开面板后顶部的就地开关；胶囊整颗只负责打开面板。 */
export function contextControls(
  t: TextFn,
  noteContext: NoteContextToggle,
  memory: MemoryState,
  role: RoleControlState,
): ContextControls {
  const onOff = [
    { value: 'on', label: t('memoryEffectiveOn') },
    { value: 'off', label: t('memoryEffectiveOff') },
  ]
  const roleOn = role.status !== null && role.status.effectiveSource !== 'default'
  const roleBlank = roleCardsBlank(role.status)
  return {
    notes: h('div', { className: 'dsh-readpilot-context-control' },
      h('span', { className: 'dsh-readpilot-settings-row-label' }, t('featureNotes')),
      segmented(onOff, noteContext.enabled ? 'on' : 'off', noteContext.busy, value => {
        if ((value === 'on') !== noteContext.enabled) void noteContext.setBookState(value === 'on' ? 'on' : 'off')
      })),
    memory: h('div', { className: 'dsh-readpilot-context-control' },
      segmented(onOff, memory.status?.active ? 'on' : 'off', memory.busy || !memory.status, value => {
        if ((value === 'on') !== (memory.status?.active === true)) void switchMemory(memory, value === 'on')
      })),
    role: h('div', {
      className: 'dsh-readpilot-context-control',
      title: roleBlank ? t('roleCapsuleUnsetHint') : undefined,
    },
    segmented(onOff, roleOn ? 'on' : 'off', role.busy || !role.status || roleBlank, value => {
      if ((value === 'on') !== roleOn) void switchRole(role, value === 'on')
    })),
  }
}
