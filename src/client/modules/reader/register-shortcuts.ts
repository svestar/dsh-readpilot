import { h } from '../../runtime.ts'
import { NS } from '../../locale/index.ts'
import { READER_SHORTCUT_DEFAULTS } from './shortcuts.ts'
import {
  clearHostShortcutFailure,
  hostShortcutActions,
  readerShortcutBridge,
  recordHostShortcutFailure,
} from './shortcut-bridge.ts'
import { ShortcutPanel } from '../shortcuts/ShortcutPanel.ts'
import type { HostShortcutAction } from './shortcuts.ts'
import type { TextFn } from '../../lib/types.ts'

const HOST_COMMANDS: { action: HostShortcutAction; id: string; labelKey: string }[] = [
  { action: 'search', id: 'dsh-readpilot.search', labelKey: 'search' },
  { action: 'bookmark', id: 'dsh-readpilot.bookmark', labelKey: 'bookmark' },
]

/** Host-level search / bookmark commands plus the shortcut panel overlay. */
export function registerShortcuts(ctx: any, t: TextFn): void {
  registerShortcutPanel(ctx, t)
  const shortcuts = typeof ctx.get === 'function' ? ctx.get('shortcuts') : undefined
  if (!shortcuts || typeof shortcuts.register !== 'function') {
    // 没有宿主快捷键服务也要登记出来，面板与帮助才不会让用户以为按键坏了。
    ctx.effect(() => {
      for (const item of HOST_COMMANDS) {
        recordHostShortcutFailure(item.action, { reason: 'no-service', detail: '' })
      }
      return () => {
        for (const item of HOST_COMMANDS) clearHostShortcutFailure(item.action)
      }
    }, 'dsh-readpilot: shortcut fallback')
    return
  }
  for (const item of HOST_COMMANDS) {
    const command = {
      id: item.id,
      label: () => t(item.labelKey),
      aliases: [item.action],
      defaults: READER_SHORTCUT_DEFAULTS[item.action],
      regions: ['page'],
      modals: [],
      resolve: () => readerShortcutBridge
        ? { status: 'handled' as const, run: readerShortcutBridge[item.action] }
        : { status: 'pass' as const },
    }
    ctx.effect(() => {
      try {
        const dispose = shortcuts.register(command)
        hostShortcutActions.add(item.action)
        clearHostShortcutFailure(item.action)
        return () => {
          hostShortcutActions.delete(item.action)
          dispose()
        }
      } catch (error) {
        // 宿主拒绝注册时按键会毫无反应，这里登记失败原因并保留控制台告警，
        // 面板与帮助据此标注不可用，按键回退到插件内处理。
        const detail = error instanceof Error ? error.message : String(error)
        console.warn(`dsh-readpilot: shortcut ${item.id} was not registered`, error)
        recordHostShortcutFailure(item.action, { reason: 'rejected', detail })
        return () => clearHostShortcutFailure(item.action)
      }
    }, `dsh-readpilot: shortcut ${item.id}`)
  }
}

/** The panel lives in the shell overlay so `?` can open it from any reader mount. */
function registerShortcutPanel(ctx: any, t: TextFn): void {
  if (!ctx.slots || typeof ctx.slots.register !== 'function') return
  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'dsh-readpilot.shortcuts',
    locale: NS,
  }, (props: any) => h(ShortcutPanel, { t: props?.t ?? t }))), 'dsh-readpilot: shortcut panel')
}
