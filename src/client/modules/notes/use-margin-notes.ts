import { React } from '../../runtime.ts'
import {
  MARGIN_CARD_GAP,
  MARGIN_FLOAT_WIDTH,
  anchorRects,
  createMarginCard,
  floatBox,
  hasMarginBody,
  marginRoom,
  stackTops,
} from './margin-notes.ts'
import type { MarginAnchor } from './margin-notes.ts'
import type { MutableRef, Note, NoteRef, TextFn } from '../../lib/types.ts'

/** 复用笔记层类名：定位与指针规则一致，且正文文本收集与搜索高亮都会跳过它。 */
const LAYER_CLASS = 'dsh-readpilot-note-layer dsh-readpilot-margin-layer'

interface MarginNotesOptions {
  t: TextFn
  notes: Note[]
  contentRef: MutableRef<HTMLDivElement | null>
  noteLayerRef: MutableRef<HTMLDivElement | null>
  openNoteEditor: (note: Note) => void
  deleteNote: (note: NoteRef) => Promise<void> | void
  /** 只有正文（文本）表面有页边可放；原版 PDF/EPUB 不启用。 */
  enabled: boolean
}

export interface MarginNotes {
  /** 接管一次高亮点击：窄屏下弹出浮层并返回 true，页边模式下返回 false 交给编辑器。 */
  takeHit: (note: Note) => boolean
}

/**
 * 页边注：把写了内容的批注贴到锚点旁边。
 * 页边够宽时卡片排在正文右侧，不参与正文流，因此不改变正文宽度也不触发重新分页；
 * 页边不够宽时退化为浮层，点击高亮才出现。
 */
export function useMarginNotes({
  t,
  notes,
  contentRef,
  noteLayerRef,
  openNoteEditor,
  deleteNote,
  enabled,
}: MarginNotesOptions): MarginNotes {
  const layerRef = React.useRef<HTMLDivElement | null>(null)
  const floatRef = React.useRef(false)
  const [activeId, setActiveId] = React.useState<string | null>(null)

  const paint = React.useCallback(() => {
    const host = contentRef.current
    const noteLayer = noteLayerRef.current
    if (!enabled || !host || !noteLayer) {
      layerRef.current?.remove()
      layerRef.current = null
      floatRef.current = false
      return
    }
    if (layerRef.current?.parentElement !== host) {
      layerRef.current?.remove()
      const created = host.ownerDocument.createElement('div')
      created.className = LAYER_CLASS
      host.appendChild(created)
      layerRef.current = created
    }
    const layer = layerRef.current
    if (!layer) return
    layer.textContent = ''
    const doc = host.ownerDocument
    const hostRect = host.getBoundingClientRect()
    const contentRect = noteLayer.getBoundingClientRect()
    const layerRect = layer.getBoundingClientRect()
    const room = marginRoom(hostRect.left, hostRect.right, contentRect.right)
    floatRef.current = room === null
    const handlers = {
      open: (note: Note) => openNoteEditor(note),
      remove: (note: Note) => { void deleteNote(note) },
      close: () => setActiveId(null),
    }
    const rects = anchorRects(noteLayer)
    // 只有高亮此刻在可视区内的批注才占页边；页边注层随内容滚动，所以用宿主滚动位置换算可视带。
    const visibleTop = host.scrollTop
    const visibleBottom = visibleTop + host.clientHeight
    const anchors = notes
      .filter(hasMarginBody)
      .map(note => ({ note, rect: rects.get(note.id) }))
      .filter(entry => entry.rect)
      .map(entry => {
        const rect = entry.rect!
        return {
          id: entry.note.id,
          note: entry.note,
          top: rect.top - layerRect.top,
          left: rect.left - layerRect.left,
          right: rect.right - layerRect.left,
          bottom: rect.bottom - layerRect.top,
        }
      })
      .filter(anchor => anchor.bottom > visibleTop
        && anchor.top < visibleBottom
        && anchor.right > 0
        && anchor.left < layerRect.width)
      .sort((left, right) => left.top - right.top)
    if (room) {
      const cards = anchors.map(anchor => {
        const card = createMarginCard(doc, anchor.note, t, handlers)
        card.style.left = `${room.left}px`
        card.style.width = `${room.width}px`
        layer.appendChild(card)
        return card
      })
      const tops = stackTops(anchors as MarginAnchor[], cards.map(card => card.offsetHeight))
      cards.forEach((card, index) => { card.style.top = `${tops[index]}px` })
      return
    }
    const active = anchors.find(anchor => anchor.id === activeId)
    if (!active) return
    const card = createMarginCard(doc, active.note, t, handlers, true)
    card.style.width = `${Math.min(MARGIN_FLOAT_WIDTH, layerRect.width - MARGIN_CARD_GAP * 2)}px`
    layer.appendChild(card)
    const box = floatBox(
      { left: active.left, right: active.right, top: active.top, bottom: active.bottom },
      { width: card.offsetWidth, height: card.offsetHeight },
      { top: visibleTop, bottom: visibleBottom, width: layerRect.width },
    )
    card.style.left = `${box.left}px`
    card.style.top = `${box.top}px`
  }, [activeId, contentRef, deleteNote, enabled, noteLayerRef, notes, openNoteEditor, t])

  React.useEffect(() => {
    if (!enabled) {
      paint()
      return
    }
    let frame = 0
    const run = () => {
      frame = 0
      paint()
    }
    const schedule = () => {
      if (!frame && typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(run)
    }
    paint()
    const noteLayer = noteLayerRef.current
    // 高亮重绘（翻页、字号、译文到达）都会改写笔记层，页边注跟着重排。
    const observer = typeof MutationObserver === 'function' && noteLayer
      ? new MutationObserver(schedule)
      : null
    observer?.observe(noteLayer as Node, { childList: true, subtree: true })
    // 滚动不冒泡，用捕获阶段接住任意层级的滚动；页边注只画可视区内的批注。
    window.addEventListener('scroll', schedule, { capture: true, passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      observer?.disconnect()
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule, { capture: true })
      window.removeEventListener('resize', schedule)
    }
  }, [enabled, noteLayerRef, paint])

  React.useEffect(() => () => {
    layerRef.current?.remove()
    layerRef.current = null
  }, [])

  const takeHit = React.useCallback((note: Note) => {
    if (!floatRef.current || !hasMarginBody(note)) return false
    setActiveId(previous => (previous === note.id ? null : note.id))
    return true
  }, [])

  return { takeHit }
}
