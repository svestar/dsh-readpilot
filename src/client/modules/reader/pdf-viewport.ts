/**
 * 正文容器可用尺寸通道：VisualReader 挂载后测量并发布，useVisual 用它算 PDF 自适应缩放。
 * VisualReader 的属性由 ReaderBodyView 固定，这里用模块级通道代替再加一个回调属性。
 */
export interface PdfViewportBox {
  width: number
  height: number
}

type PdfViewportListener = (box: PdfViewportBox) => void

let current: PdfViewportBox = { width: 0, height: 0 }
const listeners = new Set<PdfViewportListener>()

export function publishPdfViewport(next: PdfViewportBox): void {
  const width = Number.isFinite(next.width) && next.width > 0 ? next.width : 0
  const height = Number.isFinite(next.height) && next.height > 0 ? next.height : 0
  if (width === current.width && height === current.height) return
  current = { width, height }
  for (const listener of [...listeners]) listener(current)
}

export function pdfViewport(): PdfViewportBox {
  return current
}

export function subscribePdfViewport(listener: PdfViewportListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
