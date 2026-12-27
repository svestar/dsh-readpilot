/** 客户端 hook 测试用的最小 React 替身：带 ref/state/effect 依赖、卸载清理与全局托盘。 */

import { bindRuntime } from '../../src/client/runtime.ts'

export const settle = async (rounds = 8) => {
  for (let index = 0; index < rounds; index += 1) await new Promise(resolve => setImmediate(resolve))
}

function sameDeps(left?: any[], right?: any[]): boolean {
  return Boolean(left && right && left.length === right.length && left.every((value, index) => Object.is(value, right[index])))
}

/** 最小 React 替身：`mount` 跑 hook（带 ref/state/effect 依赖），`render` 展开视图组件。 */
export function createHarness(options: { stableSetters?: boolean } = {}) {
  const states: any[] = [], refs: any[] = [], setters: Array<(value: any) => void> = []
  const memos: Array<{ deps?: any[]; value: any }> = []
  const slots: Array<{ deps?: any[]; cleanup?: () => void }> = []
  let hookIndex = 0, effectIndex = 0, dirty = false, initialState = false
  let pending: Array<{ slot: number; fn: () => any; deps?: any[] }> = []
  const hookReact = {
    createElement: () => null,
    useRef(initial: any) { const index = hookIndex++; if (initialState || !(index in refs)) refs[index] = { current: initial }; return refs[index] },
    useState(initial: any) {
      const index = hookIndex++
      if (!(index in states) || initialState) {
        const value = typeof initial === 'function' ? initial() : initial
        if (initialState) dirty = dirty || !Object.is(value, states[index])
        states[index] = value
      }
      const setter = (value: any) => {
        const next = typeof value === 'function' ? value(states[index]) : value
        if (!Object.is(next, states[index])) { states[index] = next; dirty = true }
      }
      if (!options.stableSetters) return [states[index], setter]
      setters[index] ??= setter
      return [states[index], setters[index]]
    },
    useCallback(fn: any, deps?: any[]) {
      const index = hookIndex++
      if (memos[index] && initialState) return fn
      if (memos[index] && sameDeps(memos[index].deps, deps)) return memos[index].value
      memos[index] = { deps, value: fn }
      return fn
    },
    useMemo(factory: () => any, deps?: any[]) {
      const index = hookIndex++
      if (memos[index] && sameDeps(memos[index].deps, deps)) return memos[index].value
      const value = factory(); memos[index] = { deps, value }; return value
    },
    useEffect(fn: () => any, deps?: any[]) {
      const slot = effectIndex++
      if (!slots[slot]?.deps || !deps || !sameDeps(slots[slot].deps, deps)) pending.push({ slot, fn, deps })
    },
    useSyncExternalStore(_subscribe: any, getSnapshot: any) { hookIndex += 1; return getSnapshot() },
    Component: class {},
  }
  const viewReact = {
    createElement(type: any, props: any, ...children: any[]) {
      return { type, props: { ...(props ?? {}), children }, children }
    },
    useState(initial: any) { return [typeof initial === 'function' ? initial() : initial, () => {}] },
    useRef() { return { current: null } },
    useCallback(fn: any) { return fn },
    useMemo(factory: () => any) { return factory() },
    useEffect() {},
    useSyncExternalStore(_subscribe: any, getSnapshot: any) { return getSnapshot() },
    Component: class {},
  }
  const bind = (react: any) => bindRuntime((name: string) => {
    if (name === 'react') return react
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast', MarkdownText: 'MarkdownText' }
    throw new Error(`unexpected require: ${name}`)
  })
  return {
    mount<T>(useHook: () => T, options: { initialState?: boolean } = {}): T {
      bind(hookReact)
      let result!: T
      for (let pass = 0; pass < 12; pass += 1) {
        hookIndex = 0; effectIndex = 0; pending = []; dirty = false; initialState = pass === 0 && options.initialState === true
        result = useHook()
        const effects = pending; pending = []
        for (const item of effects) {
          slots[item.slot]?.cleanup?.()
          const cleanup = item.fn()
          slots[item.slot] = { deps: item.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
        }
        if (!dirty && pending.length === 0) break
      }
      return result
    },
    render<T>(component: () => T): T { bind(viewReact); return component() },
    cleanup() { for (const slot of slots) slot?.cleanup?.(); slots.length = 0 },
  }
}

/** 客户端 hook 依赖的浏览器全局，返回恢复函数。 */
export function installGlobals() {
  const timers = new Map<number, () => void>()
  let timerId = 0
  const keys = ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame']
  const previous = new Map(keys.map(key => [key, (globalThis as any)[key]]))
  const restore = () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete (globalThis as any)[key]
      else (globalThis as any)[key] = value
    }
  }
  ;(globalThis as any).window = {
    localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false }), innerWidth: 1400,
    addEventListener() {}, removeEventListener() {},
    getComputedStyle: () => ({ width: '800px', paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0' }),
    setTimeout: (fn: () => void) => { timers.set(++timerId, fn); return timerId },
    clearTimeout: (id: number) => { timers.delete(id) },
  }
  ;(globalThis as any).document = { addEventListener() {}, removeEventListener() {} }
  ;(globalThis as any).requestAnimationFrame = (fn: () => void) => { fn(); return 0 }
  ;(globalThis as any).cancelAnimationFrame = () => {}
  return { restore }
}
