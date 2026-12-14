import type { HostContext } from '../../types.ts'

export interface LibraryWorkspaceScopeOptions {
  ctx?: HostContext
  workspaceId(): string | null
}

/** 判定会话是否属于书库工作区，供未绑书对话的角色注入使用。 */
export function createLibraryWorkspaceScope({ ctx, workspaceId }: LibraryWorkspaceScopeOptions) {
  return (sessionId: string): boolean => {
    const registry = ctx?.get('workspaceRegistry') as any
    const id = workspaceId()
    const workspace = id && typeof registry?.get === 'function' ? registry.get(id) : undefined
    const ids = workspace?.sessionIds
    return Array.isArray(ids) && ids.includes(sessionId)
  }
}
