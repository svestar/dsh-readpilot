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
