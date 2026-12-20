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

interface ErrorDocument {
  body?: unknown
  documentElement?: unknown
  querySelector?: (selector: string) => unknown
}

/** 旧宿主非业务 500 错误页的脱敏文案；用于识别没有结构化标记的错误文档。 */
const LEGACY_INTERNAL_ERROR_MESSAGE = '插件内部错误'

function tagNameOf(node: unknown): string {
  const element = node as { localName?: string; tagName?: string } | null
  return String(element?.localName ?? element?.tagName ?? '').toLowerCase()
}

function hasLegacyMessage(node: unknown): boolean {
  return String((node as { textContent?: string | null } | null)?.textContent ?? '').trim() === LEGACY_INTERNAL_ERROR_MESSAGE
}

function legacyError(): EpubFrameError {
  return { code: 'media-error', message: LEGACY_INTERNAL_ERROR_MESSAGE, retryable: false }
}

/** 旧宿主或代理返回的无标记 500 页面只有单个脱敏 `<pre>`；带 document 标记的正常章节已由调用方排除。 */
function legacyFrameError(doc: ErrorDocument | null | undefined): EpubFrameError | null {
  const body = (doc?.body ?? doc?.querySelector?.('body')) as { children?: ArrayLike<unknown>; textContent?: string | null } | null | undefined
  if (body) {
    const children = Array.from(body.children ?? [])
    if (children.length === 1 && tagNameOf(children[0]) === 'pre' && hasLegacyMessage(body)) return legacyError()
  }
  const root = doc?.documentElement ?? doc?.querySelector?.('html')
  if (tagNameOf(root) === 'pre' && hasLegacyMessage(root)) return legacyError()
  return null
}

/** 从 iframe 文档读取宿主媒体路由的结构化错误或旧宿主脱敏错误页；成功文档返回 null。 */
export function readEpubFrameError(doc: ErrorDocument | null | undefined): EpubFrameError | null {
  const node = doc?.querySelector?.('[data-dsh-readpilot-media-error]') as AttributeNode | null
  if (node) {
    const code = node.getAttribute?.('data-code')?.trim() || 'media-error'
    const message = node.getAttribute?.('data-message') ?? ''
    return { code, message, retryable: node.getAttribute?.('data-retryable') === 'true' }
  }
  // 正常章节带服务端注入的标记，跳过 legacy 回退，避免正文结构被误判为旧错误页。
  if (doc?.querySelector?.('[data-dsh-readpilot-document]')) return null
  return legacyFrameError(doc)
}

/** 本地化 EPUB 视觉错误文案；字典缺失时回退宿主原文。 */
export function epubErrorText(error: EpubFrameError, t: TextFn): string {
  const cause = Object.assign(new Error(error.message || error.code), { code: error.code })
  return messageOf(cause, t)
}
