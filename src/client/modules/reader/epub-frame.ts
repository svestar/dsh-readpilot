import { messageOf } from '../../lib/helpers.ts'
import type { TextFn } from '../../lib/types.ts'

export interface EpubFrameError {
  code: string
  message: string
  retryable: boolean
}

interface AttributeNode {
  getAttribute?: (name: string) => string | null
}

/** 从 iframe 文档读取宿主媒体路由的结构化错误；成功文档返回 null。 */
export function readEpubFrameError(doc: { querySelector?: (selector: string) => unknown } | null | undefined): EpubFrameError | null {
  const node = doc?.querySelector?.('[data-dsh-readpilot-media-error]') as AttributeNode | null
  if (!node) return null
  const code = node.getAttribute?.('data-code')?.trim() || 'media-error'
  const message = node.getAttribute?.('data-message') ?? ''
  return { code, message, retryable: node.getAttribute?.('data-retryable') === 'true' }
}

/** 本地化 EPUB 视觉错误文案；字典缺失时回退宿主原文。 */
export function epubErrorText(error: EpubFrameError, t: TextFn): string {
  const cause = Object.assign(new Error(error.message || error.code), { code: error.code })
  return messageOf(cause, t)
}
