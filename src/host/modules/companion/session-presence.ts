import type { HostContext } from '../../types.ts'

export interface SessionPresenceOptions {
  ctx?: HostContext
  /** 已归档的会话 id：归档会话不再算存活。 */
  archived(): string[]
}

/**
 * 判定会话是否仍在宿主中。只有权威来源明确说“不存在”才返回 false：
 * 服务缺失、列表未就绪或读取失败都按仍存在处理，避免把加载失败当成删除而清掉绑定。
 */
export function createSessionPresence(options: SessionPresenceOptions) {
  function liveInMemory(sessionId: string): boolean {
    const sessions = options.ctx?.get('sessions') as any
    if (sessions && typeof sessions.get === 'function' && sessions.get(sessionId)) return true
    const agents = options.ctx?.get('agents') as any
    return Boolean(agents && typeof agents.get === 'function' && agents.get(sessionId))
  }

  /** 会话查询的结论：true 存在、false 明确不存在、null 无法确认。 */
  async function queryPresence(sessionId: string): Promise<boolean | null> {
    const query = options.ctx?.get('sessionQuery') as any
    if (!query) return null
    if (typeof query.readSession === 'function') {
      try {
        if (await query.readSession(sessionId)) return true
      } catch {
        // 读不到日志说明不了会话已被删除，交给会话列表判断。
      }
    }
    if (typeof query.listSessions !== 'function') return null
    try {
      const records = await query.listSessions()
      if (!Array.isArray(records)) return null
      return records.some((record: any) => record?.header?.id === sessionId)
    } catch {
      return null
    }
  }

  async function alive(sessionId: string): Promise<boolean> {
    if (options.archived().includes(sessionId)) return false
    if (liveInMemory(sessionId)) return true
    return (await queryPresence(sessionId)) !== false
  }

  return { alive }
}
