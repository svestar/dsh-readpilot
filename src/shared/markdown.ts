import {
  fenceLanguage,
  isFenceClose,
  leadingSpaces,
  listContentIndent,
  matchFenceOpen,
  stripIndent,
  type FenceOpening,
} from './markdown-fence.ts'

export interface MarkdownBlock {
  type: 'p' | 'h' | 'code' | 'hr' | 'quote' | 'li' | 'table' | 'image' | 'footnote'
  text?: string
  level?: number
  ordered?: boolean
  index?: number
  checked?: boolean
  indent?: number
  lang?: string
  rows?: string[][]
  src?: string
  alt?: string
  footnoteId?: string
}

function tableCells(line: string): string[] {
  let value = line.trim()
  if (value.startsWith('|')) value = value.slice(1)
  if (value.endsWith('|')) value = value.slice(0, -1)
  const cells: string[] = []
  let current = ''
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index]
    if (character === '\\' && value[index + 1] === '|') {
      current += '|'
      index += 1
    } else if (character === '|') {
      cells.push(current.trim())
      current = ''
    } else {
      current += character
    }
  }
  cells.push(current.trim())
  return cells
}

function tableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line)
}

function indentOf(line: string): number {
  const spaces = /^\s*/.exec(line)?.[0].replace(/\t/g, '  ').length ?? 0
  return Math.floor(spaces / 2)
}

export interface MarkdownParse {
  blocks: MarkdownBlock[]
  /** 每行是否位于围栏内（含开启行、内容行与闭合行）；章节切分据此跳过代码里的 `#`。 */
  fenceLines: boolean[]
}

/**
 * 单次消费流程：围栏状态、列表容器与各类块在同一次遍历里推进。
 * 表格、脚注等被块解析消费的行只沿用当前围栏状态，不会开启围栏；
 * 但它们与普通行走同一套容器退出判断。
 */
export function parseMarkdownWithFences(text: unknown): MarkdownParse {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  const blocks: MarkdownBlock[] = []
  const fenceLines = lines.map(() => false)
  let paragraph: string[] = []
  let fence: FenceOpening | null = null
  let fenceBody: string[] | null = null
  let fenceLang = ''
  const containerIndents: number[] = []
  const containerIndent = () => containerIndents[containerIndents.length - 1] ?? 0

  // 缩进退到哪层就弹到哪层，保留仍有效的外层容器；顶层 4 空格缩进因此在任何容器外都不算围栏。
  // 表格/脚注消费的行同样要经过这里，否则列表在无缩进行结束时不退役，后续围栏会被误剥。
  const exitContainerIfShallower = (line: string) => {
    while (containerIndents.length > 0 && leadingSpaces(line) < containerIndents[containerIndents.length - 1]) {
      containerIndents.pop()
    }
  }
  const enterContainer = (line: string) => {
    const indent = listContentIndent(line)
    while (containerIndents.length > 0 && containerIndents[containerIndents.length - 1] >= indent) {
      containerIndents.pop()
    }
    containerIndents.push(indent)
  }

  const flushParagraph = () => {
    const value = paragraph.join('\n').trim()
    if (value) blocks.push({ type: 'p', text: value })
    paragraph = []
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (fence) {
      fenceLines[index] = true
      if (isFenceClose(stripIndent(line, containerIndent()), fence)) {
        blocks.push({ type: 'code', text: (fenceBody ?? []).join('\n'), lang: fenceLang })
        fence = null
        fenceBody = null
      } else {
        fenceBody?.push(line)
      }
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      continue
    }
    // 非空行缩进小于列表容器缩进即退出容器；顶层 4 空格缩进因此在任何容器外都不算围栏。
    exitContainerIfShallower(line)
    const footnote = /^\[\^([^\]]+)\]:\s*(.*)$/.exec(line)
    if (footnote) {
      flushParagraph()
      let footnoteText = footnote[2]
      while (index + 1 < lines.length && /^(?:\s{2,}|\t)\S/.test(lines[index + 1])) {
        index += 1
        exitContainerIfShallower(lines[index])
        footnoteText += `\n${lines[index].replace(/^\s{2,4}/, '')}`
      }
      blocks.push({ type: 'footnote', footnoteId: footnote[1].trim(), text: footnoteText })
      continue
    }
    const setext = index + 1 < lines.length ? /^(=+|-{2,})\s*$/.exec(lines[index + 1]) : null
    const blockLike = /^(?:>|[-*+]\s|\d+[.)]\s|#{1,6}\s|```|~~~|!\[|\|)/.test(line)
    if (paragraph.length === 0 && setext && line.trim() && !blockLike) {
      flushParagraph()
      blocks.push({ type: 'h', level: setext[1][0] === '=' ? 1 : 2, text: line.trim() })
      index += 1
      continue
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (heading) {
      flushParagraph()
      blocks.push({ type: 'h', level: heading[1].length, text: heading[2] })
      continue
    }
    if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
      flushParagraph()
      blocks.push({ type: 'hr', text: '' })
      continue
    }
    if (line.includes('|') && index + 1 < lines.length && tableSeparator(lines[index + 1])) {
      flushParagraph()
      exitContainerIfShallower(lines[index + 1])
      const rows = [tableCells(line)]
      index += 2
      while (index < lines.length && lines[index].trim() && lines[index].includes('|')) {
        exitContainerIfShallower(lines[index])
        rows.push(tableCells(lines[index]))
        index += 1
      }
      index -= 1
      blocks.push({ type: 'table', rows, text: rows.flat().join(' ') })
      continue
    }
    const opening = matchFenceOpen(stripIndent(line, containerIndent()))
    if (opening) {
      flushParagraph()
      fence = opening
      fenceBody = []
      fenceLang = fenceLanguage(opening)
      fenceLines[index] = true
      continue
    }
    if (/^>\s?/.test(line)) {
      flushParagraph()
      const quoteLines: string[] = []
      while (index < lines.length && /^>\s?/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^>\s?/, ''))
        index += 1
      }
      index -= 1
      blocks.push({ type: 'quote', text: quoteLines.join('\n') })
      continue
    }
    const task = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line)
    if (task) {
      flushParagraph()
      enterContainer(line)
      blocks.push({ type: 'li', indent: indentOf(task[1]), checked: task[2].toLowerCase() === 'x', text: task[3] })
      continue
    }
    const ordered = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line)
    if (ordered) {
      flushParagraph()
      enterContainer(line)
      blocks.push({ type: 'li', ordered: true, indent: indentOf(ordered[1]), index: Number(ordered[2]), text: ordered[3] })
      continue
    }
    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line)
    if (bullet) {
      flushParagraph()
      enterContainer(line)
      blocks.push({ type: 'li', indent: indentOf(bullet[1]), text: bullet[2] })
      continue
    }
    const image = /^!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)\s*$/.exec(line.trim())
    if (image) {
      flushParagraph()
      const alt = image[1].trim()
      blocks.push({ type: 'image', text: alt, src: image[2], alt })
      continue
    }
    paragraph.push(line)
  }
  if (fenceBody) blocks.push({ type: 'code', text: fenceBody.join('\n'), lang: fenceLang })
  flushParagraph()
  return { blocks, fenceLines }
}

/** Parse the top-level Markdown blocks used by reading, chat and long notes. */
export function parseMarkdownBlocks(text: unknown): MarkdownBlock[] {
  return parseMarkdownWithFences(text).blocks
}
