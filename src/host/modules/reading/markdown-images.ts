import { codeSpanAt, codeSpanRanges, overlapsCodeSpan } from '../../../shared/code-span.ts'

const IMAGE_TARGET = /(!\[[^\]]*\]\(\s*)([^)\s]+)([^)]*\))/g

/** 只有书库内的相对图片需要重写：非空，且不带协议、根路径或锚点前缀。 */
export function isRelativeImageSrc(src: string): boolean {
  if (typeof src !== 'string' || !src) return false
  return !/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(src)
}

/** Rewrite relative Markdown image destinations outside inline code while leaving URLs and absolute paths alone. */
export function rewriteInlineImages(text: string, resolve: (src: string) => string): string {
  const codeSpans = codeSpanRanges(text)
  let result = ''
  let cursor = 0
  for (const match of text.matchAll(IMAGE_TARGET)) {
    const start = match.index ?? 0
    const [, prefix, src, suffix] = match
    // 代码 span 覆盖图片起点或目的地时，图片语法本身属于代码，整段按原文保留；
    // alt 内自成一体的代码 span 不影响图片识别。
    const destination = start + prefix.length
    if (overlapsCodeSpan(codeSpans, start, start + 1)) continue
    // 目的地里的反引号属于路径字面量；只有从 alt 延伸过来、覆盖目的地的代码 span 才遮蔽整段图片语法。
    const crossing = codeSpanAt(codeSpans, destination)
    if (crossing && crossing.start < destination) continue
    if (!isRelativeImageSrc(src)) continue
    result += `${text.slice(cursor, start)}${prefix}${resolve(src)}${suffix}`
    cursor = start + match[0].length
  }
  return result + text.slice(cursor)
}
