/** 伴读 hook 测试用的最小 React harness：驱动 state、ref、effect 与会话绑定。 */

import { bindRuntime } from '../../src/client/runtime.ts'

const globalAny = globalThis as any

/** `render` 只重跑 hook，`mount`/`unmount` 执行 effect 与清理函数。 */
export function companionHarness() {
  const slots: any[] = []
  const cleanups: Array<() => void> = []
  const pendingEffects: Array<() => any> = []
  let hookIndex = 0
  globalAny.window = {
    innerWidth: 1440,
    setTimeout: () => 0,
    clearTimeout: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  const React = {
    createElement: () => null,
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      return [slots[index], (value: any) => { slots[index] = typeof value === 'function' ? value(slots[index]) : value }]
    },
    useRef(initial: any) {
      const index = hookIndex++
      slots[index] ??= { current: initial }
      return slots[index]
    },
    useCallback: (callback: any) => callback,
    useMemo: (factory: any) => factory(),
    useEffect(effect: () => any) {
      const index = hookIndex++
      if (index in slots) return
      slots[index] = true
      pendingEffects.push(effect)
    },
    useSyncExternalStore: (_subscribe: any, getSnapshot: any) => getSnapshot(),
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') {
      return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    }
    throw new Error(`unexpected require: ${name}`)
  })
  return {
    render<T>(hook: () => T): T {
      hookIndex = 0
      return hook()
    },
    /** 执行已登记的 effect 并保留清理函数，模拟挂载完成。 */
    mount(): void {
      for (const effect of pendingEffects.splice(0)) {
        const cleanup = effect()
        if (typeof cleanup === 'function') cleanups.push(cleanup)
      }
    },
    /** 执行清理函数，模拟组件卸载。 */
    unmount(): void {
      for (const cleanup of cleanups.splice(0)) cleanup()
    },
  }
}
