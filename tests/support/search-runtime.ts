/**
 * 搜索高亮与搜索 hook 的测试夹具：linkedom 没有 Range 与 CSS Custom Highlight API，
 * 这里的替身只补高亮层与 hook 用到的那部分行为。
 */

import { parseHTML } from 'linkedom'
import { bindRuntime } from '../../src/client/runtime.ts'

export interface FakeRange {
  startContainer: any
  startOffset: number
  endContainer: any
  endOffset: number
  setStart(node: any, offset: number): void
  setEnd(node: any, offset: number): void
}

export interface FakeHighlight {
  ranges: FakeRange[]
  add(range: FakeRange): void
}

/** 解析一段正文 HTML，并补上高亮用到的 setStart/setEnd。 */
export function setupContent(html: string): HTMLElement {
  const { document } = parseHTML(`<html><body><div id="content">${html}</div></body></html>`)
  ;(document as any).createRange = () => {
    const range: FakeRange = {
      startContainer: null,
      startOffset: 0,
      endContainer: null,
      endOffset: 0,
      setStart(node, offset) {
        range.startContainer = node
        range.startOffset = offset
      },
      setEnd(node, offset) {
        range.endContainer = node
        range.endOffset = offset
      },
    }
    return range
  }
  return document.getElementById('content') as unknown as HTMLElement
}

export interface HighlightApi {
  registry: Map<string, FakeHighlight>
  restore(): void
}

export function installHighlightApi(): HighlightApi {
  const registry = new Map<string, FakeHighlight>()
  class Highlight implements FakeHighlight {
    ranges: FakeRange[] = []
    add(range: FakeRange) {
      this.ranges.push(range)
    }
  }
  const host = globalThis as any
  const previousCss = host.CSS
  const previousHighlight = host.Highlight
  host.CSS = { highlights: registry }
  host.Highlight = Highlight
  return {
    registry,
    restore() {
      if (previousCss === undefined) delete host.CSS
      else host.CSS = previousCss
      if (previousHighlight === undefined) delete host.Highlight
      else host.Highlight = previousHighlight
    },
  }
}

export function rangeText(range: FakeRange): string {
  const value = typeof range.startContainer?.nodeValue === 'string' ? range.startContainer.nodeValue : ''
  return value.slice(range.startOffset, range.endOffset)
}

export interface SearchHookRuntime {
  render<T>(hook: () => T): T
}

/** 绑定一个能返回元素树的 React 替身，用于直接调用视图组件。 */
export function bindViewRuntime(): { createElement: (type: any, props: any, ...children: any[]) => any } {
  const React = {
    createElement(type: any, props: any, ...children: any[]) {
      return { type, props: { ...(props ?? {}), children }, children }
    },
    useState(initial: any) {
      return [initial, () => {}]
    },
    useEffect() {},
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') {
      return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    }
    throw new Error(`unexpected require: ${name}`)
  })
  return React
}

/** 展开元素树（含函数组件），供视图断言按 className 或标签取节点。 */
export function collectNodes(node: any, out: any[] = []): any[] {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) collectNodes(child, out)
    return out
  }
  out.push(node)
  if (typeof node.type === 'function') collectNodes(node.type(node.props), out)
  return collectNodes(node.children, out)
}

/** 绑定一个只实现 useState/useRef/useCallback/useMemo/useEffect 的 React 替身。 */
export function bindSearchRuntime(): SearchHookRuntime {
  let states: any[] = []
  const refs: any[] = []
  const cleanups = new Map<number, () => void>()
  const previousDeps = new Map<number, readonly unknown[] | undefined>()
  let cursor = 0
  let pending: Array<{ slot: number; run: () => void | (() => void); deps?: readonly unknown[] }> = []
  const React = {
    createElement() {
      return null
    },
    useState(initial: any) {
      const slot = cursor++
      if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial
      return [states[slot], (value: any) => {
        states[slot] = typeof value === 'function' ? value(states[slot]) : value
      }]
    },
    useRef(initial: any) {
      const slot = cursor++
      refs[slot] ??= { current: initial }
      return refs[slot]
    },
    useCallback(callback: any) {
      cursor += 1
      return callback
    },
    useMemo(factory: any) {
      cursor += 1
      return factory()
    },
    useEffect(run: () => void | (() => void), deps?: readonly unknown[]) {
      const slot = cursor++
      pending.push({ slot, run, deps })
    },
  }
  bindRuntime((name: string) => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    if (name === '@deepseek-ai/dsh-client-ui-primitives/client') {
      return { Modal: 'Modal', Tooltip: 'Tooltip', Toast: 'Toast' }
    }
    throw new Error(`unexpected require: ${name}`)
  })
  return {
    render<T>(hook: () => T): T {
      cursor = 0
      pending = []
      const value = hook()
      for (const effect of pending) {
        const previous = previousDeps.get(effect.slot)
        const unchanged = previous !== undefined
          && effect.deps !== undefined
          && previous.length === effect.deps.length
          && previous.every((item, index) => Object.is(item, effect.deps![index]))
        if (unchanged) continue
        cleanups.get(effect.slot)?.()
        const cleanup = effect.run()
        if (typeof cleanup === 'function') cleanups.set(effect.slot, cleanup)
        else cleanups.delete(effect.slot)
        previousDeps.set(effect.slot, effect.deps)
      }
      return value
    },
  }
}
