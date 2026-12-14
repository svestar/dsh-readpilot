export const ROLE_ENDPOINT = 'role'

export type RoleScope = 'global' | 'book'
export type RoleSource = 'book' | 'global' | 'default'
/** 本书角色来源：跟随全局合成、强制默认身份、使用本书卡。 */
export type RoleBookSource = 'inherit' | 'default' | 'book'

export interface RoleCardView {
  text: string
  characters: number
}

export interface RoleHistoryView extends RoleCardView {
  id: string
  createdAt: number
}

export interface RoleState {
  enabled: boolean
  /** 本书的显式来源；inherit 表示跟随全局设置。 */
  bookSource: RoleBookSource
  /** 本书是否注入“你就是这个角色”的声明与边界提示；缺省继承全局。 */
  playPrompt: boolean
  /** 全局边界提示开关；决定工作区未绑书对话的注入与本书初始值。 */
  globalPlayPrompt: boolean
  bookId: string
  globalText: string
  bookText: string
  defaultText: string
  effectiveText: string
  effectiveSource: RoleSource
  globalHistory: RoleHistoryView[]
  bookHistory: RoleHistoryView[]
}
