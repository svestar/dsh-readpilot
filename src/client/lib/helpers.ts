import type { ChatMessage, Screen, TextFn } from './types.ts'

export function messageOf(error: unknown, t?: TextFn): string {
  const code = (error as { code?: unknown } | null)?.code
  if (t && typeof code === 'string' && code) {
    const key = `error.${code}`
    const localized = t(key)
    if (localized && localized !== key) return localized
  }
  return error instanceof Error ? error.message : String(error)
}

export function pdfChapterIdForPage(screen: Screen, page: number, fallbackChapterId: string): string {
  if (screen.kind !== 'book') return fallbackChapterId
  let previousId = ''
  let previousPage = -Infinity
  for (const item of screen.detail.toc) {
    if (typeof item.page !== 'number') continue
    if (item.page === page) return item.id
    if (item.page < page && item.page > previousPage) {
      previousPage = item.page
      previousId = item.id
    }
  }
  return previousId || fallbackChapterId
}

/** 当前 PDF 页的活动章：同页多目录项时优先当前选中章；没有精确页时仍保留当前章。 */
export function activePdfChapterId(screen: Screen, page: number, fallbackChapterId: string): string {
  if (screen.kind !== 'book') return fallbackChapterId
  const exact = screen.detail.toc.filter(item => item.page === page)
  if (exact.some(item => item.id === fallbackChapterId)) return fallbackChapterId
  return exact[0]?.id ?? fallbackChapterId
}

function saveBlob(fileName: string, blob: Blob): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !document.body) return
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function downloadText(fileName: string, text: string): void {
  saveBlob(fileName, new Blob([text], { type: 'text/markdown;charset=utf-8' }))
}

export function downloadZip(fileName: string, base64: string): void {
  if (typeof atob !== 'function') return
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  saveBlob(fileName, new Blob([bytes], { type: 'application/zip' }))
}

export function formatSize(bytes: unknown): string {
  if (!Number.isFinite(bytes)) return ''
  const value = bytes as number
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(1)} MB`
}

export function textOfContent(content: unknown): string {
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  return content
    .filter(block => block && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
    .trim()
}

export function foldTranscript(entries: readonly any[] | null | undefined): ChatMessage[] {
  const messages: ChatMessage[] = []
  for (const entry of entries ?? []) {
    if (!entry || entry.type !== 'event' || !entry.event) continue
    const event = entry.event
    if (event.type !== 'user/message' && event.type !== 'assistant/message') continue
    const data = event.data ?? {}
    const message = data.message ?? data
    const source = message.source ?? data.source
    if (event.type === 'user/message' && source && source.kind !== 'user') continue
    const text = textOfContent(message.content ?? data.content)
    if (!text) continue
    messages.push({
      key: `${event.type}-${event.seq ?? messages.length}`,
      role: event.type === 'user/message' ? 'user' : 'assistant',
      text,
    })
  }
  return messages
}

export function timestampOf(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

export function blockJumpFraction(offset: unknown, length: unknown): number {
  const value = typeof offset === 'number' && Number.isFinite(offset) ? offset : 0
  const total = typeof length === 'number' && Number.isFinite(length) ? length : 0
  if (total <= 0 || value < 0 || value > total) return 0
  return Math.min(1, Math.max(0, value / total))
}

/** 笔记高亮重绘键：页码、布局就绪和译文版本任一变化都要重新测量。 */
export function noteLayoutKey(page: number, layoutReady: boolean, translationRevision: string): string {
  return `${page}:${layoutReady ? 1 : 0}:${translationRevision}`
}

export function blockIndexAtOffset(blocks: ReadonlyArray<{ text?: string }> | null | undefined, offset: number): number {
  if (!Array.isArray(blocks) || blocks.length === 0) return 0
  const wanted = Number.isFinite(offset) ? offset : 0
  let start = 0
  let fallback = 0
  for (let index = 0; index < blocks.length; index += 1) {
    const text = typeof blocks[index]?.text === 'string' ? blocks[index].text : ''
    if (wanted < start) break
    fallback = index
    if (wanted <= start + text.length) return index
    start += text.length + 2
  }
  return fallback
}

// Client-wide utility surface: preferences, note anchors, markdown parsing and
// note diffs each own their implementation, and are re-exported here so every
// reader view reads them from one place.
export * from './preferences.ts'
export * from './chat-width.ts'
export * from '../modules/notes/anchors.ts'
export * from '../../shared/markdown.ts'
export * from '../modules/notes/diff.ts'
