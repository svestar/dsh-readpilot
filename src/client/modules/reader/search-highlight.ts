/**
 * 正文搜索命中高亮：用 CSS Custom Highlight API 标注文本区间，
 * 不插入标记节点，避免与 React 管理的正文 DOM 冲突。
 */

export interface TextMatchRange {
  start: number
  end: number
}

const ALL_HIGHLIGHT = 'dsh-readpilot-search'
const ACTIVE_HIGHLIGHT = 'dsh-readpilot-search-active'
const SHOW_TEXT = 4
const SPECIAL_PATTERN = /[.*+?^${}()|[\]\\]/g

interface HighlightLike {
  add(range: Range): void
}

interface HighlightSupport {
  registry: { set(name: string, highlight: HighlightLike): void; delete(name: string): boolean }
  create: () => HighlightLike
}

function highlightSupport(): HighlightSupport | null {
  const host = globalThis as any
  if (!host.CSS?.highlights || typeof host.Highlight !== 'function') return null
  return {
    registry: host.CSS.highlights,
    create: () => new host.Highlight(),
  }
}

/** 大小写不敏感的字面匹配，返回不重叠的字符区间。 */
export function literalMatchRanges(text: string, query: string): TextMatchRange[] {
  if (!text || !query) return []
  const pattern = new RegExp(query.replace(SPECIAL_PATTERN, '\\$&'), 'gi')
  const ranges: TextMatchRange[] = []
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    ranges.push({ start: match.index, end: match.index + match[0].length })
  }
  return ranges
}

function blockIndexOf(node: Node): number | null {
  const block = node.parentElement?.closest('[data-block-index]') ?? null
  if (!block) return null
  const value = Number(block.getAttribute('data-block-index'))
  return Number.isInteger(value) && value >= 0 ? value : null
}

/**
 * 标注容器内全部字面命中；activeBlockIndex 指向跳转目标块，
 * 该块命中使用更强样式。译文节点不是原文，跳过。
 */
export function applySearchHighlight(container: HTMLElement, query: string, activeBlockIndex: number | null): void {
  clearSearchHighlight()
  const support = highlightSupport()
  if (!support || !query) return
  const doc = container.ownerDocument
  const all = support.create()
  const active = support.create()
  let allCount = 0
  let activeCount = 0
  const walker = doc.createTreeWalker(container, SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? ''
    if (!text || node.parentElement?.closest('[data-translation-index]')) continue
    const isActive = activeBlockIndex !== null && blockIndexOf(node) === activeBlockIndex
    for (const range of literalMatchRanges(text, query)) {
      const domRange = doc.createRange()
      domRange.setStart(node, range.start)
      domRange.setEnd(node, range.end)
      if (isActive) {
        active.add(domRange)
        activeCount += 1
      } else {
        all.add(domRange)
        allCount += 1
      }
    }
  }
  if (allCount > 0) support.registry.set(ALL_HIGHLIGHT, all)
  if (activeCount > 0) support.registry.set(ACTIVE_HIGHLIGHT, active)
}

/** 只移除本插件注册的高亮，不影响宿主或其他插件。 */
export function clearSearchHighlight(): void {
  const support = highlightSupport()
  if (!support) return
  support.registry.delete(ALL_HIGHLIGHT)
  support.registry.delete(ACTIVE_HIGHLIGHT)
}
