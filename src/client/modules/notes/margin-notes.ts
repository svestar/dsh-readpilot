import { isAnnotationKind } from './mark-filters.ts'
import type { Note, TextFn } from '../../lib/types.ts'

/** 页边注几何：卡片最大宽度、与正文的间距，以及窄于多少就放不下页边注。 */
export const MARGIN_CARD_WIDTH = 200
export const MARGIN_FLOAT_WIDTH = 260
export const MARGIN_CARD_GAP = 12
export const MARGIN_MIN_WIDTH = 140

export interface MarginRoom {
  /** 页边注区域相对宿主层左边缘的起点。 */
  left: number
  width: number
}

/**
 * 正文右侧到宿主右边缘之间能放页边注的区域（坐标相对宿主左边缘）。
 * 放不下 MARGIN_MIN_WIDTH 时返回 null，调用方退化为浮层。
 */
export function marginRoom(hostLeft: number, hostRight: number, contentRight: number): MarginRoom | null {
  const width = Math.min(MARGIN_CARD_WIDTH, hostRight - contentRight - MARGIN_CARD_GAP * 2)
  if (width < MARGIN_MIN_WIDTH) return null
  return { left: contentRight - hostLeft + MARGIN_CARD_GAP, width }
}

export interface MarginAnchor {
  id: string
  top: number
}

/** 卡片顶边与锚点对齐；锚点太密时按前一张卡片的实测高度顺延，避免互相遮挡。 */
export function stackTops(anchors: readonly MarginAnchor[], heights: readonly number[]): number[] {
  const tops: number[] = []
  let cursor = Number.NEGATIVE_INFINITY
  anchors.forEach((anchor, index) => {
    const top = Math.max(anchor.top, cursor)
    tops.push(top)
    cursor = top + (heights[index] ?? 0) + MARGIN_CARD_GAP
  })
  return tops
}

export interface AnchorRect {
  left: number
  right: number
  top: number
  bottom: number
}

export interface FloatBox {
  left: number
  top: number
}

/**
 * 窄屏浮层：贴在锚点下方，下方放不下且上方放得下时翻到上方，并夹在可见区域内。
 * 坐标与 bounds 同源（宿主层内容坐标）。
 */
export function floatBox(
  anchor: AnchorRect,
  size: { width: number; height: number },
  bounds: { top: number; bottom: number; width: number },
): FloatBox {
  const below = anchor.bottom + MARGIN_CARD_GAP
  const above = anchor.top - size.height - MARGIN_CARD_GAP
  const fitsBelow = below + size.height <= bounds.bottom
  const top = fitsBelow || above < bounds.top ? below : above
  const left = Math.max(
    MARGIN_CARD_GAP,
    Math.min(anchor.left, bounds.width - size.width - MARGIN_CARD_GAP),
  )
  return {
    left,
    top: Math.max(
      bounds.top + MARGIN_CARD_GAP,
      Math.min(top, bounds.bottom - size.height - MARGIN_CARD_GAP),
    ),
  }
}

/** 同一条批注的多段高亮合成一个包围盒，页边注以它为锚。 */
export function anchorRects(layer: Element | null): Map<string, AnchorRect> {
  const anchors = new Map<string, AnchorRect>()
  if (!layer) return anchors
  for (const hit of layer.querySelectorAll<HTMLElement>('.dsh-readpilot-note-hit')) {
    const id = hit.dataset.noteId
    if (!id) continue
    const rect = hit.getBoundingClientRect()
    const current = anchors.get(id)
    if (!current) {
      anchors.set(id, { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom })
      continue
    }
    current.left = Math.min(current.left, rect.left)
    current.right = Math.max(current.right, rect.right)
    current.top = Math.min(current.top, rect.top)
    current.bottom = Math.max(current.bottom, rect.bottom)
  }
  return anchors
}

/** 只有写了内容的批注才占页边；纯划线与书签没有可展示的正文。 */
export function hasMarginBody(note: Note): boolean {
  return isAnnotationKind(note.kind) && typeof note.note === 'string' && note.note.trim().length > 0
}

export interface MarginCardHandlers {
  open: (note: Note) => void
  remove: (note: Note) => void
  close?: () => void
}

/** 页边注卡片：正文点开编辑，删除走既有反馈层；浮层额外带一个收起动作。 */
export function createMarginCard(
  doc: Document,
  note: Note,
  t: TextFn,
  handlers: MarginCardHandlers,
  floating = false,
): HTMLDivElement {
  const card = doc.createElement('div')
  card.className = 'dsh-readpilot-margin-note'
  card.dataset.noteId = note.id
  if (floating) card.dataset.floating = 'true'
  const body = doc.createElement('button')
  body.type = 'button'
  body.className = 'dsh-readpilot-margin-note-body'
  body.title = t('noteAction')
  body.textContent = note.note
  body.addEventListener('click', () => handlers.open(note))
  const actions = doc.createElement('div')
  actions.className = 'dsh-readpilot-margin-note-actions'
  if (floating && handlers.close) {
    const close = doc.createElement('button')
    close.type = 'button'
    close.className = 'dsh-readpilot-margin-note-action'
    close.textContent = t('close')
    close.addEventListener('click', () => handlers.close?.())
    actions.appendChild(close)
  }
  const remove = doc.createElement('button')
  remove.type = 'button'
  remove.className = 'dsh-readpilot-margin-note-action'
  remove.textContent = t('delete')
  remove.addEventListener('click', () => handlers.remove(note))
  actions.appendChild(remove)
  card.appendChild(body)
  card.appendChild(actions)
  return card
}
