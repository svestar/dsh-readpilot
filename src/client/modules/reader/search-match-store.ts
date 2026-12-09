/**
 * 搜索浮层逐项跳转的桥：阅读面板不向浮层传命中状态，浮层从这里订阅计数并触发跳转，
 * 状态由 `useSearch` 在每次标注落定后发布。
 */

export interface SearchMatchNavState {
  total: number
  /** 当前项序号；-1 表示还没有选中任何命中。 */
  ordinal: number
  step: (delta: number) => void
}

type Listener = () => void

let nav: SearchMatchNavState | null = null
const listeners = new Set<Listener>()

/** 逐项跳转的下一个序号：没有当前项时按方向取首尾，否则在命中数内循环。 */
export function stepMatchOrdinal(current: number, total: number, delta: number): number {
  if (total <= 0) return -1
  if (current < 0) return delta > 0 ? 0 : total - 1
  return (current + delta + total) % total
}

export function publishSearchMatchNav(next: SearchMatchNavState | null): void {
  nav = next
  for (const listener of [...listeners]) listener()
}

export function searchMatchNav(): SearchMatchNavState | null {
  return nav
}

export function subscribeSearchMatchNav(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
