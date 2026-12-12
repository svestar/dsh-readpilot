import type { RoleSource, RoleState } from '../../../shared/contracts/role.ts'
import type { TextFn } from '../../lib/types.ts'

export function roleSourceLabel(t: TextFn, source: RoleSource): string {
  if (source === 'book') return t('roleSourceBook')
  if (source === 'global') return t('roleSourceGlobal')
  return t('roleSourceDefault')
}

/** 两张角色卡都空白：面板顶部提示先写一张角色卡。 */
export function roleCardsBlank(status: RoleState | null): boolean {
  return status !== null && !status.globalText.trim() && !status.bookText.trim()
}
