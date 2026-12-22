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
function leadingSpaces(value: string): number {
  return /^[ \t]*/.exec(value)![0].replace(/\t/g, '  ').length
}

/** 扣除列表容器缩进：围栏在容器内最多还能再占 3 个空格，判定前先去掉容器那一层。 */
function stripIndent(line: string, indent: number): string {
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

export interface FenceScan {
  /** 扣除列表容器缩进后的行，围栏判定按它进行。 */
  normalized: string
  /** 该行位于围栏内（含开启行与闭合行），其中的 `#` 不是标题。 */
  inFence: boolean
  /** 开启行提供的围栏标记；内容行与闭合行为 null。 */
  opening: FenceOpening | null
  /** 该行闭合了当前围栏。 */
  closes: boolean
}

/**
 * 逐行扫描围栏，返回每行归一化后的文本与围栏归属。
 * 列表项把内容抬进容器后，容器内最多再缩进 3 个空格仍算围栏；顶层 4 个空格缩进不算。
 */
export function scanMarkdownFences(lines: readonly string[]): FenceScan[] {
  const scans: FenceScan[] = []
  let fence: FenceOpening | null = null
  let containerIndent = 0
  for (const line of lines) {
    if (fence) {
      const normalized = stripIndent(line, containerIndent)
      const closes = isFenceClose(normalized, fence)
      scans.push({ normalized, inFence: true, opening: null, closes })
      if (closes) fence = null
      continue
    }
    if (line.trim() && leadingSpaces(line) === 0 && !/^(?:[-*+]\s|\d+[.)]\s)/.test(line)) containerIndent = 0
    const normalized = stripIndent(line, containerIndent)
    const opening = matchFenceOpen(normalized)
    if (opening) {
      fence = opening
      scans.push({ normalized, inFence: true, opening, closes: false })
      continue
    }
    const item = LIST_ITEM.exec(line)
    if (item) containerIndent = item[0].replace(/\t/g, '  ').length
    scans.push({ normalized, inFence: false, opening: null, closes: false })
  }
  return scans
}
