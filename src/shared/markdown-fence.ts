/** CommonMark 围栏解析：章节切分与块解析共用同一实现，避免两处规则漂移。 */
export interface FenceOpening {
  char: '`' | '~'
  length: number
  /** info string（去掉首尾空白）；反引号围栏的 info string 不允许再含反引号。 */
  info: string
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/

/** 开启围栏：3 个以上同字符反引号或波浪号，其余文本作为 info string。 */
export function matchFenceOpen(line: string): FenceOpening | null {
  const match = FENCE_OPEN.exec(line)
  if (!match) return null
  const info = match[2].trim()
  if (match[1][0] === '`' && info.includes('`')) return null
  return { char: match[1][0] as '`' | '~', length: match[1].length, info }
}

/** 闭合围栏：同字符、长度不短于开启围栏，且其后只有空白。 */
export function isFenceClose(line: string, fence: { char: string; length: number }): boolean {
  const match = FENCE_CLOSE.exec(line)
  return !!match && match[1][0] === fence.char && match[1].length >= fence.length
}

/** info string 的第一个词是语言标记，与渲染层 `language-*` 的取值规则一致。 */
export function fenceLanguage(fence: FenceOpening): string {
  return fence.info.split(/\s+/)[0] ?? ''
}
