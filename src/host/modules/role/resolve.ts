import type { RoleBookSource, RoleSource } from '../../../shared/contracts/role.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { defaultRoleText } from './defaults.ts'

export interface RoleResolutionInput {
  enabled: boolean
  bookSource: RoleBookSource
  globalText: string
  bookText: string
  language: WorkspaceLanguage
}

export interface ResolvedRole {
  text: string
  source: RoleSource
}

/**
 * 本书显式选择“默认角色”时强制默认身份；选择“本书角色”时用本书卡，
 * 卡为空回退到跟随全局；缺省跟随全局，由全局开关与全局卡决定。
 */
export function resolveRole(input: RoleResolutionInput): ResolvedRole {
  const fallback = defaultRoleText(input.language)
  const book = input.bookText.trim()
  if (input.bookSource === 'book' && book) return { text: book, source: 'book' }
  if (input.bookSource === 'default') return { text: fallback, source: 'default' }
  const global = input.globalText.trim()
  if (input.enabled && global) return { text: global, source: 'global' }
  return { text: fallback, source: 'default' }
}
