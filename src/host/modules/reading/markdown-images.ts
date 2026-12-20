const IMAGE_TARGET = /(!\[[^\]]*\]\(\s*)([^)\s]+)([^)]*\))/g
const INLINE_CODE = /(`+)[^`]*?\1/g

/** 只有书库内的相对图片需要重写：非空，且不带协议、根路径或锚点前缀。 */
export function isRelativeImageSrc(src: string): boolean {
  if (typeof src !== 'string' || !src) return false
  return !/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(src)
}

/** Rewrite relative Markdown image destinations outside inline code while leaving URLs and absolute paths alone. */
export function rewriteInlineImages(text: string, resolve: (src: string) => string): string {
  let result = ''
  let cursor = 0
  for (const code of text.matchAll(INLINE_CODE)) {
    const start = code.index ?? 0
    result += `${rewritePlainSegment(text.slice(cursor, start), resolve)}${code[0]}`
    cursor = start + code[0].length
  }
  return result + rewritePlainSegment(text.slice(cursor), resolve)
}

function rewritePlainSegment(segment: string, resolve: (src: string) => string): string {
  return segment.replace(IMAGE_TARGET, (match, prefix: string, src: string, suffix: string) =>
    isRelativeImageSrc(src) ? `${prefix}${resolve(src)}${suffix}` : match)
}
