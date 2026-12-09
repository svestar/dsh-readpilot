/** 书签记录的真实阅读位置：所在源文块与块内偏移。 */
export interface ReadingSpot {
  blockIndex: number
  offset: number
}

export interface BlockSpan {
  index: number
  /** 阅读顺序的左边缘：分页双栏时先排左栏，再排右栏。 */
  left: number
  top: number
  bottom: number
  /** 块内文本长度，与跳回时按 textContent 换算页内比例的口径一致。 */
  length: number
}

export interface ViewportBox {
  top: number
  bottom: number
  left: number
  right: number
}

/** 正文可见区域：容器与正文列的交集，页框比容器窄时以页框为准。 */
export function readingViewport(container: Element | null, inner: Element | null): ViewportBox | null {
  if (!container || !inner) return null
  const outer = container.getBoundingClientRect()
  const column = inner.getBoundingClientRect()
  const box = {
    top: Math.max(outer.top, column.top),
    bottom: Math.min(outer.bottom, column.bottom),
    left: Math.max(outer.left, column.left),
    right: Math.min(outer.right, column.right),
  }
  return box.bottom > box.top && box.right > box.left ? box : null
}

/**
 * 视口内可见的源文块。块跨页或跨栏时上下边缘取全部片段，
 * 这样被上缘切掉的那部分仍然参与偏移换算。
 */
export function readBlockSpans(root: Element | null, viewport: ViewportBox): BlockSpan[] {
  if (!root) return []
  const spans: BlockSpan[] = []
  for (const element of root.querySelectorAll<HTMLElement>('[data-block-index]')) {
    const index = Number(element.getAttribute('data-block-index'))
    if (!Number.isInteger(index) || index < 0) continue
    const rects = [...element.getClientRects()]
    const visible = rects.filter(rect => rect.width > 0.5
      && rect.height > 0.5
      && rect.bottom > viewport.top
      && rect.top < viewport.bottom
      && rect.right > viewport.left
      && rect.left < viewport.right)
    if (visible.length === 0) continue
    spans.push({
      index,
      left: Math.min(...visible.map(rect => rect.left)),
      top: Math.min(...rects.map(rect => rect.top)),
      bottom: Math.max(...rects.map(rect => rect.bottom)),
      length: element.textContent?.length ?? 0,
    })
  }
  return spans
}

/**
 * 阅读上缘落在哪个块的哪个偏移：块整体可见时取块首，
 * 被上缘切过时按上缘之上的高度占块高的比例换算成字符偏移。
 */
export function readingSpot(spans: readonly BlockSpan[], edgeTop: number): ReadingSpot | null {
  const ordered = [...spans].sort((left, right) => left.left - right.left
    || left.top - right.top
    || left.index - right.index)
  const first = ordered.find(span => span.bottom > edgeTop)
  if (!first) return null
  const height = first.bottom - first.top
  const hidden = Math.max(0, Math.min(height, edgeTop - first.top))
  return {
    blockIndex: first.index,
    offset: Math.round(first.length * (height > 0 ? hidden / height : 0)),
  }
}

/** 当前阅读位置；原版 PDF/EPUB 没有正文块可测，返回 null。 */
export function currentReadingSpot(container: Element | null): ReadingSpot | null {
  const inner = container?.querySelector('.dsh-readpilot-reader-inner') ?? null
  const viewport = readingViewport(container, inner)
  if (!inner || !viewport) return null
  return readingSpot(readBlockSpans(inner, viewport), viewport.top)
}

/** 书签落库的位置：量不到正文块时退回章首（块 0、偏移 0）。 */
export function bookmarkPosition(spot: ReadingSpot | null): ReadingSpot {
  return spot ?? { blockIndex: 0, offset: 0 }
}
