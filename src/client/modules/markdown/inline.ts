import { h } from '../../runtime.ts'
import { codeSpanAt, codeSpanRanges, type CodeSpan } from '../../../shared/code-span.ts'

type InlineToken =
  | { kind: 'text'; value: string }
  | { kind: 'code'; value: string }
  | { kind: 'emphasis'; tag: 'strong' | 'em' | 's'; children: InlineToken[] }
  | { kind: 'link'; href: string; children: InlineToken[] }
  | { kind: 'image'; src: string; alt: string; raw: string }
  | { kind: 'footnote'; id: string }
  | { kind: 'autolink'; href: string; raw: string }
  | { kind: 'url'; href: string }

/** CommonMark：内容首尾各有一个空格且不全为空格时，各去掉一个，内部空白按原文保留。 */
function codeSpanContent(value: string): string {
  if (value.length < 2 || !value.startsWith(' ') || !value.endsWith(' ')) return value
  return value.trim() ? value.slice(1, -1) : value
}

function safeHref(value: string): string | null {
  if (!/^(https?:|mailto:|#)/i.test(value)) return null
  return value
}

export function safeImageSrc(value: string): string | null {
  if (!value || /^(?:javascript|vbscript):/i.test(value)) return null
  if (/^(?:https?:|data:image\/|\/|\.{1,2}\/)/i.test(value)) return value
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) return value
  return null
}

// 粘性正则从当前位置匹配，避免对超长段落反复切片。
const DESTINATION = /\(\s*([^)\s]+)\s*\)/y
const AUTOLINK = /<((?:https?|mailto):[^>\s]+)>/y
const FOOTNOTE = /\[\^([^\]]+)\]/y
const BARE_URL = /https?:\/\/[^\s<)]+/iy

// 强调可以互相嵌套，交替使用 `*` 与 `**` 的长文本会线性加深递归；超过该层数后按字面文本处理。
const MAX_EMPHASIS_DEPTH = 8

function findDelimiter(text: string, from: number, mark: string, spans: readonly CodeSpan[]): number {
  for (let index = from; index < text.length; index += 1) {
    if (text[index] === '\n') return -1
    if (text[index] === '`') {
      const span = codeSpanAt(spans, index)
      if (span) index = span.end - 1
      continue
    }
    if (text.startsWith(mark, index)) return index
  }
  return -1
}

/** 链接文本/图片 alt 的结束 `]`；嵌套 `[` 与转义字符不参与配对。 */
function bracketEnd(text: string, from: number, spans: readonly CodeSpan[]): number {
  for (let index = from; index < text.length; index += 1) {
    const char = text[index]
    if (char === '\\') {
      index += 1
      continue
    }
    if (char === '`') {
      const span = codeSpanAt(spans, index)
      if (span) index = span.end - 1
      continue
    }
    if (char === '[') return -1
    if (char === ']') return index
  }
  return -1
}

function destinationAt(text: string, close: number): { value: string; end: number } | null {
  if (text[close + 1] !== '(') return null
  DESTINATION.lastIndex = close + 1
  const match = DESTINATION.exec(text)
  if (!match) return null
  return { value: match[1], end: match.index + match[0].length }
}

function parseImage(text: string, start: number, spans: readonly CodeSpan[]): { token: InlineToken; end: number } | null {
  const close = bracketEnd(text, start + 2, spans)
  if (close < 0) return null
  const target = destinationAt(text, close)
  if (!target) return null
  const alt = plainText(parseInline(text.slice(start + 2, close), false))
  return { token: { kind: 'image', src: target.value, alt, raw: text.slice(start, target.end) }, end: target.end }
}

function parseLink(text: string, start: number, spans: readonly CodeSpan[]): { token: InlineToken; end: number } | null {
  const close = bracketEnd(text, start + 1, spans)
  if (close < 0) return null
  const target = destinationAt(text, close)
  if (!target) return null
  return {
    token: { kind: 'link', href: target.value, children: parseInline(text.slice(start + 1, close), false) },
    end: target.end,
  }
}

/**
 * 递归下降的行内解析：先按起点识别代码 span、图片、链接、强调、删除线、脚注、
 * 自动链接与裸 URL，再对强调与链接文本递归解析，因此标签/alt 内可以出现行内代码，
 * 而代码 span 内的图片与链接不会被解析。
 */
export function parseInline(text: string, allowLinks = true, depth = 0): InlineToken[] {
  const spans = text.includes('`') ? codeSpanRanges(text) : []
  const tokens: InlineToken[] = []
  let pending = ''
  let spanIndex = 0
  const flush = () => {
    if (!pending) return
    tokens.push({ kind: 'text', value: pending })
    pending = ''
  }
  let index = 0
  while (index < text.length) {
    while (spanIndex < spans.length && spans[spanIndex].end <= index) spanIndex += 1
    const span = spans[spanIndex]
    if (span && span.start === index) {
      flush()
      tokens.push({ kind: 'code', value: codeSpanContent(text.slice(index + span.ticks, span.end - span.ticks)) })
      index = span.end
      continue
    }
    const char = text[index]
    if (char === '*' || char === '~') {
      const mark = char === '~' ? '~~' : text.startsWith('**', index) ? '**' : '*'
      if (text.startsWith(mark, index) && depth < MAX_EMPHASIS_DEPTH) {
        const close = findDelimiter(text, index + mark.length, mark, spans)
        if (close > index + mark.length) {
          flush()
          tokens.push({
            kind: 'emphasis',
            tag: mark === '~~' ? 's' : mark === '**' ? 'strong' : 'em',
            children: parseInline(text.slice(index + mark.length, close), allowLinks, depth + 1),
          })
          index = close + mark.length
          continue
        }
      }
    } else if (char === '!' && allowLinks) {
      const image = parseImage(text, index, spans)
      if (image) {
        flush()
        tokens.push(image.token)
        index = image.end
        continue
      }
    } else if (char === '[') {
      FOOTNOTE.lastIndex = index
      const footnote = FOOTNOTE.exec(text)
      if (footnote) {
        flush()
        tokens.push({ kind: 'footnote', id: footnote[1] })
        index = footnote.index + footnote[0].length
        continue
      }
      const link = allowLinks ? parseLink(text, index, spans) : null
      if (link) {
        flush()
        tokens.push(link.token)
        index = link.end
        continue
      }
    } else if (char === '<') {
      AUTOLINK.lastIndex = index
      const autolink = AUTOLINK.exec(text)
      if (autolink) {
        flush()
        tokens.push({ kind: 'autolink', href: autolink[1], raw: autolink[0] })
        index = autolink.index + autolink[0].length
        continue
      }
    } else if (allowLinks && (char === 'h' || char === 'H')) {
      BARE_URL.lastIndex = index
      const url = BARE_URL.exec(text)
      if (url) {
        flush()
        tokens.push({ kind: 'url', href: url[0] })
        index = url.index + url[0].length
        continue
      }
    }
    pending += char
    index += 1
  }
  flush()
  return tokens
}

function plainText(tokens: readonly InlineToken[]): string {
  let value = ''
  for (const token of tokens) {
    if (token.kind === 'text' || token.kind === 'code') value += token.value
    else if (token.kind === 'image') value += token.alt
    else if (token.kind === 'footnote') value += `[^${token.id}]`
    else if (token.kind === 'url') value += token.href
    else if (token.kind === 'autolink') value += token.raw.slice(1, -1)
    else value += plainText(token.children)
  }
  return value
}

export function inline(text: string, prefix: string): any[] {
  return renderInline(parseInline(text), prefix, { index: 0 })
}

/** 递归合并子节点：不对可能很大的数组使用展开，避免触发参数上限 RangeError。 */
function appendAll(target: any[], source: readonly any[]): void {
  for (const node of source) target.push(node)
}

function renderInline(tokens: readonly InlineToken[], prefix: string, counter: { index: number }): any[] {
  const nodes: any[] = []
  for (const token of tokens) {
    if (token.kind === 'text') {
      if (token.value) nodes.push(token.value)
      continue
    }
    const key = `${prefix}-${counter.index}`
    counter.index += 1
    if (token.kind === 'code') {
      nodes.push(h('code', { key }, token.value))
    } else if (token.kind === 'emphasis') {
      nodes.push(h(token.tag, { key }, renderInline(token.children, prefix, counter)))
    } else if (token.kind === 'image') {
      const src = safeImageSrc(token.src)
      if (src) nodes.push(h('img', { key, src, alt: token.alt, loading: 'lazy', className: 'dsh-readpilot-inline-image' }))
      else nodes.push(token.alt || token.raw)
    } else if (token.kind === 'link') {
      const href = safeHref(token.href)
      const children = renderInline(token.children, prefix, counter)
      if (href) nodes.push(h('a', { key, href, target: '_blank', rel: 'noreferrer' }, children))
      else appendAll(nodes, children)
    } else if (token.kind === 'footnote') {
      const id = token.id.replace(/[^A-Za-z0-9_-]/g, '-')
      nodes.push(h('sup', { key, className: 'dsh-readpilot-footnote-ref' },
        h('a', { href: `#dsh-readpilot-fn-${id}`, id: `dsh-readpilot-fnref-${id}` }, id)))
    } else if (token.kind === 'autolink') {
      const href = safeHref(token.href)
      if (href) nodes.push(h('a', { key, href, target: '_blank', rel: 'noreferrer' }, token.raw.slice(1, -1)))
      else nodes.push(token.raw)
    } else {
      nodes.push(h('a', { key, href: token.href, target: '_blank', rel: 'noreferrer' }, token.href))
    }
  }
  return nodes
}
