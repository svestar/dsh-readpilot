import { findNoteOccurrence } from '../../lib/helpers.ts'
import { noteBlockMatch, rangeForNodes } from '../notes/anchors.ts'
import type { Selection } from '../../lib/types.ts'

const SOURCE_SKIP_SELECTOR = [
  '[data-translation-index]',
  '.dsh-readpilot-note-layer',
  '.dsh-readpilot-li-marker',
  '.dsh-readpilot-footnote-id',
  '.dsh-readpilot-footnote-ref',
].join(', ')
const SHOW_TEXT = 4

export class SelectionActionError extends Error {
  retryable: boolean

  constructor(message: string, retryable: boolean) {
    super(message)
    this.name = 'SelectionActionError'
    this.retryable = retryable
  }
}

export interface QuoteRange {
  range: Range
  text: string
  blockIndex: number | null
  blockOffset: number
  /** PDF 原版可见页；text/EPUB 为空。 */
  page?: number
}

/** 只收集原文节点，跳过译文、笔记层与渲染生成的行号/脚注标号。 */
function collectSourceTextNodes(root: Element): { nodes: Text[]; text: string } {
  const doc = root.ownerDocument
  const walker = doc.createTreeWalker(root, SHOW_TEXT)
  const nodes: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement
    if (!parent || parent.closest(SOURCE_SKIP_SELECTOR)) continue
    nodes.push(node as Text)
  }
  return { nodes, text: nodes.map(node => node.nodeValue ?? '').join('') }
}

/** 用同一套源文坐标回算 Range 的块位置，避免把生成标号算进 blockOffset。 */
function sourcePositionOfRange(range: Range, root: Element): { blockIndex: number | null; blockOffset: number } {
  const startNode = range.startContainer
  const element = startNode.nodeType === 1 ? startNode as Element : startNode.parentElement
  const block = element?.closest?.('[data-block-index]') ?? null
  if (!block || !root.contains(block)) return { blockIndex: null, blockOffset: 0 }
  const value = Number(block.getAttribute('data-block-index'))
  const blockIndex = Number.isInteger(value) && value >= 0 ? value : null
  const source = collectSourceTextNodes(block)
  let offset = 0
  for (const node of source.nodes) {
    if (node === startNode) {
      const length = node.nodeValue?.length ?? 0
      return { blockIndex, blockOffset: offset + Math.max(0, Math.min(range.startOffset, length)) }
    }
    offset += node.nodeValue?.length ?? 0
  }
  return { blockIndex, blockOffset: 0 }
}

function sourceOffsetOfNode(all: { nodes: Text[] }, target: Text | undefined): number | null {
  if (!target) return null
  let offset = 0
  for (const node of all.nodes) {
    if (node === target) return offset
    offset += node.nodeValue?.length ?? 0
  }
  return null
}

/** 整章回退时，先用目标块的源文起点 + 块内偏移作为 prefer，而不是带分隔符的章节 offset。 */
function sourcePreferredOffset(
  root: Element,
  all: { nodes: Text[]; text: string },
  blockIndex: number,
  blockOffset: number,
): number {
  const block = root.querySelector(`[data-block-index="${blockIndex}"]`)
  if (!block) return 0
  const source = collectSourceTextNodes(block)
  const start = sourceOffsetOfNode(all, source.nodes[0])
  return start === null ? 0 : start + Math.max(0, Math.min(blockOffset, source.text.length))
}

/** 没有 blockIndex 时，按章节 offset 找到所属块；分隔符归属前一块。 */
function blockAtChapterOffset(root: Element, chapterOffset: number): { index: number; offset: number } | null {
  let chapterCursor = 0
  let last: { index: number; length: number } | null = null
  for (const block of Array.from(root.querySelectorAll<HTMLElement>('[data-block-index]'))) {
    const value = Number(block.getAttribute('data-block-index'))
    if (!Number.isInteger(value) || value < 0) continue
    const length = collectSourceTextNodes(block).text.length
    last = { index: value, length }
    if (chapterOffset <= chapterCursor + length) {
      return { index: value, offset: Math.max(0, Math.min(chapterOffset - chapterCursor, length)) }
    }
    if (chapterOffset < chapterCursor + length + 2) {
      return { index: value, offset: length }
    }
    chapterCursor += length + 2
  }
  return last ? { index: last.index, offset: last.length } : null
}

/** 正文/重排：先按块定位，失败后退回整章文本。 */
export function textQuoteRange(
  root: Element,
  quote: string,
  blockIndex: number | null,
  blockOffset: number,
  chapterOffset = 0,
): QuoteRange | null {
  const doc = root.ownerDocument
  let targetIndex = blockIndex
  let targetOffset = blockOffset
  if (targetIndex === null) {
    const located = blockAtChapterOffset(root, chapterOffset)
    if (located) {
      targetIndex = located.index
      targetOffset = located.offset
    }
  }
  if (targetIndex !== null) {
    const block = root.querySelector(`[data-block-index="${targetIndex}"]`)
    if (block) {
      const scoped = collectSourceTextNodes(block)
      const match = noteBlockMatch(scoped.text, { quote, offset: targetOffset })
      if (match) {
        const range = rangeForNodes(scoped.nodes, doc, match.start, match.end)
        if (range) {
          const position = sourcePositionOfRange(range, root)
          return {
            range,
            text: scoped.text.slice(match.start, match.end),
            blockIndex: position.blockIndex ?? targetIndex,
            blockOffset: position.blockOffset,
          }
        }
      }
    }
  }
  const all = collectSourceTextNodes(root)
  const preferred = targetIndex === null
    ? Math.max(0, Math.min(chapterOffset, all.text.length))
    : sourcePreferredOffset(root, all, targetIndex, targetOffset)
  const match = findNoteOccurrence(all.text, quote, preferred)
  if (!match) return null
  const range = rangeForNodes(all.nodes, doc, match.start, match.end)
  if (!range) return null
  const position = sourcePositionOfRange(range, root)
  return {
    range,
    text: all.text.slice(match.start, match.end),
    blockIndex: position.blockIndex ?? targetIndex,
    blockOffset: position.blockOffset,
  }
}

/** PDF 原版：跨 invisible text item 建 Range，offset 沿用页内 data-offset。 */
export function pdfQuoteRange(root: Element, quote: string, preferredOffset = 0): QuoteRange | null {
  const doc = root.ownerDocument
  const nodes: Text[] = []
  const spans: Array<{ node: Text; span: HTMLElement; start: number }> = []
  let text = ''
  for (const span of Array.from(root.querySelectorAll<HTMLElement>('.dsh-readpilot-pdf-text-item'))) {
    const node = span.firstChild
    if (!node || node.nodeType !== 3) continue
    const value = node.nodeValue ?? ''
    spans.push({ node: node as Text, span, start: text.length })
    nodes.push(node as Text)
    text += value
  }
  if (!text) return null
  const match = findNoteOccurrence(text, quote, preferredOffset)
  if (!match) return null
  const range = rangeForNodes(nodes, doc, match.start, match.end)
  if (!range) return null
  const start = spans.find(entry => match.start >= entry.start && match.start < entry.start + (entry.node.nodeValue?.length ?? 0))
  const base = start ? Number(start.span.getAttribute('data-offset')) || 0 : 0
  const pageValue = start?.span.closest('[data-page]')?.getAttribute('data-page')
  const page = pageValue === undefined || pageValue === null ? undefined : Number(pageValue)
  return {
    range,
    text: text.slice(match.start, match.end),
    blockIndex: 0,
    blockOffset: base + (start ? match.start - start.start : 0),
    ...(page !== undefined && Number.isFinite(page) ? { page } : {}),
  }
}

/** EPUB iframe：在 iframe 文档内按可见文本建 Range。 */
export function documentQuoteRange(doc: Document, quote: string, preferredOffset = 0): QuoteRange | null {
  if (!doc.body) return null
  const all = collectSourceTextNodes(doc.body)
  const match = findNoteOccurrence(all.text, quote, preferredOffset)
  if (!match) return null
  const range = rangeForNodes(all.nodes, doc, match.start, match.end)
  if (!range) return null
  return {
    range,
    text: all.text.slice(match.start, match.end),
    blockIndex: null,
    blockOffset: 0,
  }
}

export function applyNativeSelection(range: Range, frame?: HTMLIFrameElement | null): void {
  frame?.focus()
  const doc = range.startContainer.ownerDocument
  const win = frame?.contentWindow ?? doc?.defaultView ?? null
  const selection = win?.getSelection()
  if (!selection) return
  selection.removeAllRanges()
  selection.addRange(range)
}

export interface SelectionRangeOptions {
  text: string
  blockIndex: number | null
  blockOffset: number
  chapterId?: string
  frame?: HTMLIFrameElement | null
  fallbackRect?: DOMRect | null
  viewportWidth?: number
}

/** 由 Range 生成浮动工具栏使用的 Selection。 */
export function selectionFromRange(range: Range, options: SelectionRangeOptions): Selection {
  const rect = range.getBoundingClientRect()
  const fallback = options.fallbackRect
  const hasRect = rect.width > 0 || rect.height > 0
  const frameRect = options.frame?.getBoundingClientRect()
  const left = (hasRect ? rect.left : fallback?.left ?? 0) + (frameRect?.left ?? 0)
  const top = (hasRect ? rect.top : fallback?.top ?? 0) + (frameRect?.top ?? 0)
  const width = hasRect ? rect.width : fallback?.width ?? 0
  const viewportWidth = options.viewportWidth ?? 0
  const x = viewportWidth > 0
    ? Math.min(Math.max(left + width / 2, 120), Math.max(120, viewportWidth - 120))
    : left + width / 2
  return {
    text: options.text.slice(0, 2000),
    blockIndex: options.blockIndex,
    offset: options.blockOffset,
    x,
    y: top,
    ...(options.chapterId ? { chapterId: options.chapterId } : {}),
    translated: false,
  }
}

/** 选中只允许发生在当前主阅读器打开的书上。 */
export function requireSelectionBook(
  actionBookId: string | undefined,
  activeBookId: string | null,
  message: string,
): string {
  if (!actionBookId || actionBookId !== activeBookId) {
    throw new SelectionActionError(message, false)
  }
  return actionBookId
}
