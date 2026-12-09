/**
 * 正文搜索命中高亮：用 CSS Custom Highlight API 标注文本区间，
 * 不插入标记节点，避免与 React 管理的正文 DOM 冲突。
 */

export interface TextMatchRange {
  start: number
  end: number
}

/** 浮层逐项跳转的目标：命中序号、所在块与块内字符偏移。 */
export interface SearchMatchTarget {
  ordinal: number
  /** 命中所在块的 data-block-index；章节标题等非块文本为 null。 */
  blockIndex: number | null
  /** 命中起点在所属块 textContent 中的字符偏移。 */
  blockOffset: number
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
  blockIndex: number | null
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

interface ContainerText {
  runs: TextRun[]
  /** 每个文本节点在所属块 textContent 中的起始偏移，含被跳过的标签文本。 */
  blockStarts: Map<Text, number>
}

/** 同一作用域内连续的原文文本节点合并成一组，用于跨节点字面匹配。 */
function containerTextOf(container: HTMLElement): ContainerText {
  const walker = container.ownerDocument.createTreeWalker(container, SHOW_TEXT)
  const runs: TextRun[] = []
  const blockStarts = new Map<Text, number>()
  let block: Element | null = null
  let blockStart = 0
  let scope: Element | null = null
  let run: TextRun | null = null
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text
    const value = text.nodeValue
    if (!value) continue
    const parent = text.parentElement
    const nextBlock = parent?.closest('[data-block-index]') ?? null
    if (nextBlock !== block) {
      block = nextBlock
      blockStart = 0
    }
    blockStarts.set(text, blockStart)
    blockStart += value.length
    if (!parent || parent.closest(SKIP_SELECTOR)) {
      // 被跳过的节点是文本边界，不能让它两侧的正文拼成跨节点命中。
      run = null
      continue
    }
    const next = scopeOf(text, container)
    if (!run || next !== scope) {
      scope = next
      run = { nodes: [], text: '', blockIndex: blockIndexOf(text) }
      runs.push(run)
    }
    run.nodes.push(text)
    run.text += value
  }
  return { runs, blockStarts }
}

interface Located {
  range: Range
  startNode: Text
  startOffset: number
}

/** 把合并文本中的区间映射回跨节点的 DOM Range。 */
function locate(doc: Document, run: TextRun, start: number, end: number): Located | null {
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
  return { range, startNode, startOffset }
}

interface MatchEntry {
  range: Range
  blockIndex: number | null
  blockOffset: number
}

/** 容器内全部字面命中，按文档顺序排列。 */
function collectMatches(container: HTMLElement, query: string): MatchEntry[] {
  const doc = container.ownerDocument
  const { runs, blockStarts } = containerTextOf(container)
  const entries: MatchEntry[] = []
  for (const run of runs) {
    for (const match of literalMatchRanges(run.text, query)) {
      const located = locate(doc, run, match.start, match.end)
      if (!located) continue
      entries.push({
        range: located.range,
        blockIndex: run.blockIndex,
        blockOffset: (blockStarts.get(located.startNode) ?? 0) + located.startOffset,
      })
    }
  }
  return entries
}

interface AppliedMatches {
  query: string
  entries: MatchEntry[]
}

let applied: AppliedMatches | null = null
let focusOrdinal = -1

function clearRegistry(): void {
  const support = highlightSupport()
  if (!support) return
  support.registry.delete(ALL_HIGHLIGHT)
  support.registry.delete(ACTIVE_HIGHLIGHT)
}

function register(entries: MatchEntry[], isActive: (entry: MatchEntry, ordinal: number) => boolean): void {
  const support = highlightSupport()
  if (!support) return
  const all = support.create()
  const active = support.create()
  let allCount = 0
  let activeCount = 0
  entries.forEach((entry, ordinal) => {
    if (isActive(entry, ordinal)) {
      active.add(entry.range)
      activeCount += 1
    } else {
      all.add(entry.range)
      allCount += 1
    }
  })
  if (allCount > 0) support.registry.set(ALL_HIGHLIGHT, all)
  if (activeCount > 0) support.registry.set(ACTIVE_HIGHLIGHT, active)
}

/**
 * 标注容器内全部字面命中，命中可跨越同一块内的内联元素；
 * activeBlockIndex 指向跳转目标块，该块命中使用更强样式。
 */
export function applySearchHighlight(container: HTMLElement, query: string, activeBlockIndex: number | null): void {
  clearSearchHighlight()
  if (!highlightSupport() || !query) return
  const entries = collectMatches(container, query)
  applied = { query, entries }
  register(entries, entry => activeBlockIndex !== null && entry.blockIndex === activeBlockIndex)
}

/** 最近一次标注的命中数；浮层用它显示计数。 */
export function searchMatchCount(): number {
  return applied?.entries.length ?? 0
}

/** 当前项序号；-1 表示还没有选中任何命中。 */
export function searchMatchFocus(): number {
  return focusOrdinal
}

/** 把序号命中的那一处标为当前项并立即重标，返回它的跳转目标。 */
export function focusSearchMatch(ordinal: number): SearchMatchTarget | null {
  const session = applied
  if (!session) return null
  const entry = session.entries[ordinal]
  if (!entry) return null
  focusOrdinal = ordinal
  clearRegistry()
  register(session.entries, (_, index) => index === ordinal)
  return { ordinal, blockIndex: entry.blockIndex, blockOffset: entry.blockOffset }
}

/** 只移除本插件注册的高亮，不影响宿主或其他插件。 */
export function clearSearchHighlight(): void {
  clearRegistry()
  applied = null
  focusOrdinal = -1
}
