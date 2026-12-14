/**
 * 组件测试用的最小虚拟节点工具：测试里的 `h()` 返回普通对象，
 * 这里只做文本收集与按条件查找，不引入 React。
 */

import { bindRuntime } from '../../src/client/runtime.ts'

export function collectText(node: any): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(collectText).join('')
  return collectText(node.children)
}

export function findAll(node: any, predicate: (node: any) => boolean, found: any[] = []): any[] {
  if (node == null || typeof node !== 'object') return found
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, predicate, found)
    return found
  }
  if (predicate(node)) found.push(node)
  return findAll(node.children, predicate, found)
}

/** 只提供组件用到的 React 表面：`h`、state、ref、callback、effect 与外部存储订阅。 */
export function fakeReact() {
  return {
    createElement(type: any, attrs: any, ...children: any[]) {
      return { type, props: attrs ?? {}, children }
    },
    useState(initial: any) {
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useRef() { return { current: null } },
    useCallback(callback: any) { return callback },
    useEffect() {},
    useSyncExternalStore(_subscribe: any, getSnapshot: any) { return getSnapshot() },
  }
}

/** 绑定测试用的 React 与宿主 UI 原语。 */
export function bindFakeRuntime(): void {
  const React = fakeReact()
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    throw new Error(`unexpected require: ${name}`)
  })
}
