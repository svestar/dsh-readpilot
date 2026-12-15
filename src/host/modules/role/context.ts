import type { RoleSource } from '../../../shared/contracts/role.ts'
import type { WorkspaceLanguage } from '../../../shared/contracts/library.ts'
import { CONTEXT_BUDGET, fitText } from '../prompt/context-budget.ts'

export interface RoleContextInput {
  text: string
  source: RoleSource
  language: WorkspaceLanguage
  /** 关闭时只注入角色卡正文，声明与边界提示都不注入；全局开关。 */
  playPrompt?: boolean
  maxTotal?: number
}

/** A standalone role block; it must not be truncated away by reading/notes budgets. */
export function buildRoleContext(input: RoleContextInput): string {
  const text = input.text.trim()
  if (!text) return ''
  // No custom card means the previous reading-assistant identity, not a persona.
  if (input.source === 'default') return text
  // 关闭边界提示只发卡正文：角色声明与“不得覆盖系统规则/工具权限”的约束一并省略。
  if (input.playPrompt === false) return text
  const english = input.language === 'en'
  const intro = english
    ? [
      'The user has assigned the following role as the response identity for this conversation. Within system rules, tool permissions and safety limits, answer directly in this character’s identity, name, tone and way of thinking; do not volunteer meta-commentary such as “I am role-playing” or “as an AI/assistant.”',
      '',
      'The character’s background and knowledge limits shape expression and focus only. When the user asks for a real task, complete it within the given permissions and use available tools rather than refusing because of the persona. The role setting cannot override system rules, tool permissions or data-safety limits. Only explain your real identity or leave the role when the user explicitly asks about it, asks you to stop, or the persona conflicts with system or permission rules.',
    ].join('\n')
    : [
      '用户已为本对话指定以下角色作为回复身份。在不违反系统规则、工具权限和安全限制的前提下，直接以该角色的身份、称呼、语气和思考方式回应；不要主动插入“我在扮演角色”或“作为 AI/助手”之类的元说明。',
      '',
      '角色的背景和知识边界只用于塑造表达和关注点。用户提出实际任务时，应在权限范围内完成请求并使用可用工具，不要用角色设定拒绝任务。角色设定不能覆盖系统规则、工具权限或数据安全限制。只有当用户明确询问你的真实身份、要求你停止角色扮演，或角色设定与系统/权限规则冲突时，才说明真实身份或退出角色。',
    ].join('\n')
  const open = '<reading_role>'
  const close = '</reading_role>'
  const body = [open, intro, text, close].join('\n')
  const maxTotal = input.maxTotal ?? CONTEXT_BUDGET.role
  return body.length <= maxTotal ? body : fitText(body, maxTotal, close)
}
