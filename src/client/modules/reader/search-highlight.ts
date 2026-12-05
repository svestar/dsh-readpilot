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
const SKIP_SELECTOR = '[data-translation-index], .dsh-readpilot-note-layer, .dsh-readpilot-li-marker, .dsh-readpilot-footnote-id, .dsh-readpilot-footnote-ref'
const RUN_SCOPE_SELECTOR = '[data-block-index], th, td, figcaption'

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

interface TextRun {
  nodes: Text[]
  text: string
  active: boolean
}

/** 命中不能跨表格单元格等视觉分隔，但同一文本容器内可跨内联元素。 */
function scopeOf(node: Node, container: HTMLElement): Element | null {
  const parent = node.parentElement
  if (!parent) return null
  const scope = parent.closest(RUN_SCOPE_SELECTOR)
  if (scope && container.contains(scope)) return scope
  if (parent === container) return container
  let element: Element = parent
  while (element.parentElement && element.parentElement !== container) {
    element = element.parentElement
  }
  return element
}

/** 同一作用域内连续的原文文本节点合并成一组，用于跨节点字面匹配。 */
function textRunsOf(container: HTMLElement, activeBlockIndex: number | null): TextRun[] {
  const walker = container.ownerDocument.createTreeWalker(container, SHOW_TEXT)
  const runs: TextRun[] = []
  let scope: Element | null = null
  let run: TextRun | null = null
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text
    const value = text.nodeValue
    if (!value) continue
    const parent = text.parentElement
    if (!parent || parent.closest(SKIP_SELECTOR)) {
      // 被跳过的节点是文本边界，不能让它两侧的正文拼成跨节点命中。
      run = null
      continue
    }
    const next = scopeOf(text, container)
    if (!run || next !== scope) {
      scope = next
      run = {
        nodes: [],
        text: '',
        active: activeBlockIndex !== null && blockIndexOf(text) === activeBlockIndex,
      }
      runs.push(run)
    }
    run.nodes.push(text)
    run.text += value
  }
  return runs
}

/** 把合并文本中的区间映射回跨节点的 DOM Range。 */
function rangeWithin(doc: Document, run: TextRun, start: number, end: number): Range | null {
  let cursor = 0
  let startNode: Text | null = null
  let startOffset = 0
  let endNode: Text | null = null
  let endOffset = 0
  for (const node of run.nodes) {
    const next = cursor + (node.nodeValue?.length ?? 0)
    if (!startNode && start < next) {
      startNode = node
      startOffset = start - cursor
    }
    if (startNode && end <= next) {
      endNode = node
      endOffset = end - cursor
      break
    }
    cursor = next
  }
  if (!startNode || !endNode) return null
  const range = doc.createRange()
  range.setStart(startNode, startOffset)
  range.setEnd(endNode, endOffset)
  return range
}

/**
 * 标注容器内全部字面命中，命中可跨越同一块内的内联元素；
 * activeBlockIndex 指向跳转目标块，该块命中使用更强样式。译文与笔记层跳过。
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
  for (const run of textRunsOf(container, activeBlockIndex)) {
    for (const match of literalMatchRanges(run.text, query)) {
      const range = rangeWithin(doc, run, match.start, match.end)
      if (!range) continue
      if (run.active) {
        active.add(range)
        activeCount += 1
      } else {
        all.add(range)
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
