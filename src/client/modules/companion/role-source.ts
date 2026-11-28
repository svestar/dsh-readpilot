import type { RoleSource } from '../../../shared/contracts/role.ts'
import type { TextFn } from '../../lib/types.ts'

export function roleSourceLabel(t: TextFn, source: RoleSource): string {
  if (source === 'book') return t('roleSourceBook')
  if (source === 'global') return t('roleSourceGlobal')
  return t('roleSourceDefault')
}
