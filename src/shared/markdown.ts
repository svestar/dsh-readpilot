import { fenceLanguage, isFenceClose, matchFenceOpen, type FenceOpening } from './markdown-fence.ts'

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

/** 行首缩开展开为空格数（制表符按 2 个空格，与 `indentOf` 一致）。 */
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

/** 列表项内容起点相对行首的展开空格数（含标记本身），后续行的缩进围栏按它归一化。 */
function contentIndent(line: string, content: string): number {
  return line.slice(0, line.length - content.length).replace(/\t/g, '  ').length
}

/** Parse the top-level Markdown blocks used by reading, chat and long notes. */
export function parseMarkdownBlocks(text: unknown): MarkdownBlock[] {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  const blocks: MarkdownBlock[] = []
  let paragraph: string[] = []
  let fence: FenceOpening | null = null
  let fenceLines: string[] = []
  // 列表项把内容抬进了容器：后续行的围栏缩进要相对容器判断，而不是相对行首。
  let containerIndent = 0

  const flushParagraph = () => {
    const value = paragraph.join('\n').trim()
    if (value) blocks.push({ type: 'p', text: value })
    paragraph = []
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (fence) {
      if (isFenceClose(stripIndent(line, containerIndent), fence)) {
        blocks.push({ type: 'code', text: fenceLines.join('\n'), lang: fenceLanguage(fence) })
        fence = null
        fenceLines = []
      } else {
        fenceLines.push(line)
      }
      continue
    }
    if (line.trim() && leadingSpaces(line) === 0 && !/^(?:[-*+]\s|\d+[.)]\s)/.test(line)) containerIndent = 0
    const opening = matchFenceOpen(stripIndent(line, containerIndent))
    if (opening) {
      flushParagraph()
      fence = opening
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      continue
    }
    const footnote = /^\[\^([^\]]+)\]:\s*(.*)$/.exec(line)
    if (footnote) {
      flushParagraph()
      let footnoteText = footnote[2]
      while (index + 1 < lines.length && /^(?:\s{2,}|\t)\S/.test(lines[index + 1])) {
        index += 1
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
      const rows = [tableCells(line)]
      index += 2
      while (index < lines.length && lines[index].trim() && lines[index].includes('|')) {
        rows.push(tableCells(lines[index]))
        index += 1
      }
      index -= 1
      blocks.push({ type: 'table', rows, text: rows.flat().join(' ') })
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
      containerIndent = contentIndent(line, task[3])
      blocks.push({ type: 'li', indent: indentOf(task[1]), checked: task[2].toLowerCase() === 'x', text: task[3] })
      continue
    }
    const ordered = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line)
    if (ordered) {
      flushParagraph()
      containerIndent = contentIndent(line, ordered[3])
      blocks.push({ type: 'li', ordered: true, indent: indentOf(ordered[1]), index: Number(ordered[2]), text: ordered[3] })
      continue
    }
    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line)
    if (bullet) {
      flushParagraph()
      containerIndent = contentIndent(line, bullet[2])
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
  if (fence) blocks.push({ type: 'code', text: fenceLines.join('\n'), lang: fenceLanguage(fence) })
  flushParagraph()
  return blocks
}
