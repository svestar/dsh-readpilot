import { quoteDraft } from '../reader/SelectionNote.ts'

/**
 * 待发送引用的桥：选中文字不再拼进草稿，而是存成一条待发送引用，
 * 由输入区渲染成可移除的卡片，发送时才拼进提示词。
 */

type Listener = () => void

let pending: string | null = null
const listeners = new Set<Listener>()

function publish(next: string | null): void {
  if (next === pending) return
  pending = next
  for (const listener of [...listeners]) listener()
}

/** 引用随消息一起发出：引用块在前，问题在后。 */
export function quotePrompt(quote: string | null, draft: string): string {
  const text = draft.trim()
  return quote ? `${quoteDraft(quote)}${text}` : text
}

export function currentQuote(): string | null {
  return pending
}

/** 记下待发送引用；空白选区不产生卡片。 */
export function attachQuote(text: string): boolean {
  const value = text.trim()
  if (!value) return false
  publish(value)
  return true
}

export function clearQuote(): void {
  publish(null)
}

export function subscribeQuote(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
