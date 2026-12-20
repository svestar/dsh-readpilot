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
    // 代码 span 内的图片语法按原文保留；alt/title 里的反引号不影响图片自身的识别。
    if (codeSpans.some(([from, to]) => start >= from && start < to)) continue
    const [, prefix, src, suffix] = match
    if (!isRelativeImageSrc(src)) continue
    result += `${text.slice(cursor, start)}${prefix}${resolve(src)}${suffix}`
    cursor = start + match[0].length
  }
  return result + text.slice(cursor)
}

/**
 * CommonMark 行内代码 span 的起止位置：连续 N 个反引号开启，
 * 由下一个恰好 N 个反引号闭合；找不到等长闭合串的反引号按普通文本处理。
 */
function codeSpanRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = []
  let index = 0
  while (index < text.length) {
    if (text[index] !== '`') {
      index += 1
      continue
    }
    const start = index
    while (text[index] === '`') index += 1
    const length = index - start
    let probe = index
    let end = -1
    while (probe < text.length) {
      if (text[probe] !== '`') {
        probe += 1
        continue
      }
      const runStart = probe
      while (text[probe] === '`') probe += 1
      if (probe - runStart === length) {
        end = probe
        break
      }
    }
    if (end === -1) continue
    ranges.push([start, end])
    index = end
  }
  return ranges
}
