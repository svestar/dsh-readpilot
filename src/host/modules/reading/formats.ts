import { basename, extname } from 'node:path'
import type { BookFormat, TextBlock } from '../../../shared/contracts/reading.ts'
import { parseMarkdownBlocks } from '../../../shared/markdown.ts'
import { ReaderError } from '../../lib/errors.ts'

export type { BookFormat, BlockType, TextBlock } from '../../../shared/contracts/reading.ts'
export { formatOf, isSupportedFormat } from '../../../shared/book-format.ts'

export interface Chapter {
  id: string
  title: string
  blocks: TextBlock[]
  chars: number
  page?: number
  href?: string
  skip?: boolean
}

export interface OutlineEntry {
  id: string
  title: string
  level: number
  page: number
}

export interface ParsedBook {
  title: string
  author: string
  chapters: Chapter[]
  chars: number
  outline?: OutlineEntry[]
  reflowConfidence?: number
  reflowNotes?: string[]
  pageCount?: number
  scanOnly?: boolean
}

export interface ChapterSource {
  title: string
  body: string
}

const MARKDOWN_HEADING = /^(#{1,2})[ \t]+(.+?)[ \t]*#*[ \t]*$/
const FENCE_OPEN = /^\s*(`{3,}|~{3,})/
const FENCE_CLOSE = /^\s*(`{3,}|~{3,})\s*$/
const CHAPTER_LINE = /^(第\s*[0-9零一二三四五六七八九十百千两]+\s*[章节回卷篇]|Chapter\s+[0-9]+|CHAPTER\s+[0-9]+)(?:\s|[:：.、-]|$)/

function decodeStrict(buffer: Buffer, encoding: string): string {
  return new TextDecoder(encoding, { fatal: true }).decode(buffer)
}

function assertReadableText(text: string, encoding: string): string {
  if (typeof text !== 'string') throw new ReaderError('invalid-text', `文本编码 ${encoding} 解码失败`)
  const replacement = (text.match(/\uFFFD/g) ?? []).length
  if (replacement > 0) {
    throw new ReaderError('invalid-text', `文本编码 ${encoding} 解码产生了替换字符，文件可能不是纯文本`)
  }
  let controls = 0
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0
    if (code < 0x20 && character !== '\n' && character !== '\r' && character !== '\t') controls += 1
  }
  if (text.length > 0 && controls / text.length > 0.01) {
    throw new ReaderError('invalid-text', `文本编码 ${encoding} 解码后控制字符过多，文件可能不是纯文本`)
  }
  return text
}

function decodeBom(buffer: Buffer, encoding: string): string {
  try {
    return assertReadableText(decodeStrict(buffer, encoding), encoding)
  } catch (error) {
    if (error instanceof ReaderError) throw error
    const reason = error instanceof Error ? error.message : String(error)
    throw new ReaderError('invalid-text', `无法识别文本编码（${encoding} BOM 解码失败：${reason}）`)
  }
}

export function decodeText(buffer: Buffer): string {
  if (!Buffer.isBuffer(buffer)) throw new Error('文本解码需要 Buffer')
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return decodeBom(buffer.subarray(3), 'utf-8')
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return decodeBom(buffer.subarray(2), 'utf-16le')
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return decodeBom(buffer.subarray(2), 'utf-16be')
  }
  const errors: string[] = []
  for (const encoding of ['utf-8', 'gb18030', 'big5']) {
    try {
      return assertReadableText(decodeStrict(buffer, encoding), encoding)
    } catch (error) {
      errors.push(`${encoding}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  throw new ReaderError('invalid-text', `无法识别文本编码（已尝试 UTF-8、GB18030、Big5）：${errors.join('；')}`)
}

export function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').replace(/\n{3,}/g, '\n\n').trim()
}

function splitMarkdownChapters(text: string): ChapterSource[] {
  const lines = text.split('\n')
  const marks: Array<{ line: number; title: string }> = []
  let fence: { char: string; length: number } | null = null
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (fence) {
      const closing = FENCE_CLOSE.exec(line)
      if (closing && closing[1][0] === fence.char && closing[1].length >= fence.length) fence = null
      continue
    }
    const opening = FENCE_OPEN.exec(line)
    if (opening) {
      fence = { char: opening[1][0], length: opening[1].length }
      continue
    }
    const match = MARKDOWN_HEADING.exec(line)
    if (match) marks.push({ line: index, title: match[2].trim() })
  }
  if (marks.length === 0) return []
  const chapters: ChapterSource[] = []
  const prelude = lines.slice(0, marks[0].line).join('\n').trim()
  if (prelude) chapters.push({ title: '前言', body: prelude })
  marks.forEach((mark, index) => {
    const end = index + 1 < marks.length ? marks[index + 1].line : lines.length
    const body = lines.slice(mark.line + 1, end).join('\n').trim()
    chapters.push({ title: mark.title || `第 ${index + 1} 章`, body })
  })
  return chapters
}

function splitTextChapters(text: string): ChapterSource[] {
  const lines = text.split('\n')
  const marks: Array<{ line: number; title: string }> = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim()
    if (line.length === 0 || line.length > 80) continue
    if (CHAPTER_LINE.test(line)) marks.push({ line: index, title: line })
  }
  if (marks.length === 0) return []
  const chapters: ChapterSource[] = []
  const prelude = lines.slice(0, marks[0].line).join('\n').trim()
  if (prelude) chapters.push({ title: '前言', body: prelude })
  marks.forEach((mark, index) => {
    const end = index + 1 < marks.length ? marks[index + 1].line : lines.length
    const body = lines.slice(mark.line + 1, end).join('\n').trim()
    chapters.push({ title: mark.title, body })
  })
  return chapters
}

function splitByLength(text: string, target = 6000): ChapterSource[] {
  const paragraphs = text.split(/\n{2,}/)
  const chapters: string[] = []
  let current: string[] = []
  let length = 0
  for (const paragraph of paragraphs) {
    const piece = paragraph.trim()
    if (!piece) continue
    if (length > 0 && length + piece.length > target) {
      chapters.push(current.join('\n\n'))
      current = []
      length = 0
    }
    current.push(piece)
    length += piece.length + 2
  }
  if (current.length > 0) chapters.push(current.join('\n\n'))
  if (chapters.length === 0) return []
  return chapters.map((body, index) => ({ title: `第 ${index + 1} 节`, body }))
}

export function splitChapters(text: string, format: BookFormat): ChapterSource[] {
  const normalized = normalizeText(text)
  if (!normalized) return []
  const marked = format === 'md' ? splitMarkdownChapters(normalized) : splitTextChapters(normalized)
  if (marked.length >= 2) return marked
  if (marked.length === 1) return marked
  return splitByLength(normalized)
}

function takeFrontmatter(text: string): { meta: Record<string, string>; body: string } {
  if (!text.startsWith('---\n')) return { meta: {}, body: text }
  const end = text.indexOf('\n---', 4)
  if (end === -1) return { meta: {}, body: text }
  const block = text.slice(4, end)
  const meta: Record<string, string> = {}
  for (const line of block.split('\n')) {
    const match = /^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(line.trim())
    if (match) meta[match[1].toLowerCase()] = match[2].trim().replace(/^['"]|['"]$/g, '')
  }
  const after = text.slice(end + 4)
  return { meta, body: after.startsWith('\n') ? after.slice(1) : after }
}

export function parseBlocks(body: string, format: BookFormat): TextBlock[] {
  if (format === 'md') return parseMarkdownBlocks(body) as TextBlock[]
  const blocks: TextBlock[] = []
  const lines = body.split('\n')
  let paragraph: string[] = []
  const flush = () => {
    const text = paragraph.join('\n').trim()
    if (text) blocks.push({ type: 'p', text })
    paragraph = []
  }
  for (const line of lines) {
    if (!line.trim()) {
      flush()
      continue
    }
    paragraph.push(line)
  }
  flush()
  return blocks
}

export function chapterText(chapter: { blocks: TextBlock[] }): string {
  return chapter.blocks.map(block => block.text).join('\n\n')
}

export function parseBook(buffer: Buffer, format: string, filePath: string): ParsedBook {
  if (format !== 'txt' && format !== 'md') {
    throw new Error(`同步解析不支持 ${format}，请使用 parseBookAsync`)
  }
  const raw = normalizeText(decodeText(buffer))
  const fallbackTitle = basename(filePath, extname(filePath))
  if (format === 'md') {
    const { meta, body } = takeFrontmatter(raw)
    const chapters = splitChapters(body, 'md')
    const title = meta.title || fallbackTitle
    return finalizeBook({ title, author: meta.author ?? '', chapters, format })
  }
  const chapters = splitChapters(raw, 'txt')
  return finalizeBook({ title: fallbackTitle, author: '', chapters, format })
}

export async function parseBookAsync(buffer: Buffer, format: BookFormat, filePath: string): Promise<ParsedBook> {
  if (format === 'epub') {
    const { parseEpub } = await import('./formats/epub/index.ts')
    return parseEpub(buffer, filePath)
  }
  if (format === 'pdf') {
    const { parsePdf } = await import('./formats/pdf/index.ts')
    return parsePdf(buffer, filePath)
  }
  return parseBook(buffer, format, filePath)
}

function finalizeBook({ title, author, chapters, format }: {
  title: string
  author: string
  chapters: ChapterSource[]
  format: BookFormat
}): ParsedBook {
  const normalized = (chapters.length > 0 ? chapters : [{ title: '正文', body: '' }]).map((chapter, index) => {
    const blocks = parseBlocks(chapter.body, format)
    const normalizedChapter: Chapter = {
      id: `c${String(index + 1).padStart(3, '0')}`,
      title: chapter.title.trim() || `第 ${index + 1} 章`,
      blocks: blocks.length > 0
        ? blocks
        : ([{ type: 'p', text: chapter.body.trim() }] as TextBlock[]).filter(block => block.text),
      chars: 0,
    }
    normalizedChapter.chars = chapterText(normalizedChapter).length
    return normalizedChapter
  })
  return {
    title: title.trim() || '未命名书籍',
    author: author.trim(),
    chapters: normalized,
    chars: normalized.reduce((sum, chapter) => sum + chapter.chars, 0),
  }
}
