/** CommonMark 围栏解析：章节切分与块解析共用同一实现，避免两处规则漂移。 */
export interface FenceOpening {
  char: '`' | '~'
  length: number
  /** info string（去掉首尾空白）；反引号围栏的 info string 不允许再含反引号。 */
  info: string
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/
/** 列表项内容起点（任务项计入复选框），容器缩进按它归一化后续行的围栏。 */
const LIST_ITEM = /^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/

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

/** 行首缩开展开为空格数（制表符按 2 个空格）。 */
export function leadingSpaces(value: string): number {
  return /^[ \t]*/.exec(value)![0].replace(/\t/g, '  ').length
}

/** 扣除列表容器缩进：围栏在容器内最多还能再占 3 个空格，判定前先去掉容器那一层。 */
export function stripIndent(line: string, indent: number): string {
  let removed = 0
  let index = 0
  while (index < line.length && removed < indent) {
    const char = line[index]
    if (char === ' ') removed += 1
    else if (char === '\t') removed += 2
    else break
    index += 1
  }
  return index > 0 ? line.slice(index) : line
}

/** 列表项内容起点列；不是列表项返回 0，容器只由真实列表项建立。 */
export function listContentIndent(line: string): number {
  const item = LIST_ITEM.exec(line)
  return item ? item[0].replace(/\t/g, '  ').length : 0
}
