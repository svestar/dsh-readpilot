import { blocksText, contextAround, hashText, offsetInChapter } from '../reader/anchor.ts'
import { findNoteOccurrence } from './anchors.ts'
import type { Selection } from '../../lib/types.ts'

/** notes.add 的位置与引文字段；划线、批注与编辑框共用同一套换算。 */
export interface NoteFields {
  chapterId: string
  blockIndex: number
  offset: number
  quote: string
  quotePrefix: string
  quoteSuffix: string
  textHash: string
  start: number
  end: number
  blockHash?: string
}

/**
 * 选区 → 位置与引文字段。
 * 列表符号不计入引文，偏移按去符号后的长度回退；
 * 章节内偏移优先取真实出现位置，找不到引文时才退回选区偏移。
 */
export function noteFieldsOf(
  selection: Selection,
  blocks: ReadonlyArray<{ text?: string }>,
  chapterId: string,
): NoteFields {
  const blockIndex = Number.isInteger(selection.blockIndex) ? selection.blockIndex as number : 0
  const block = blocks[blockIndex]
  const chapter = blocksText(blocks)
  const stripped = selection.text.replace(/^[\s•·▪◦●]+/, '')
  const quote = stripped || selection.text
  const shift = selection.text.length - quote.length
  const preferred = offsetInChapter(blocks, blockIndex, selection.offset) + shift
  const occurrence = findNoteOccurrence(chapter, quote, preferred)
  const start = occurrence?.start ?? preferred
  const context = contextAround(chapter, start, start + quote.length)
  return {
    chapterId,
    blockIndex,
    offset: selection.offset + shift,
    quote,
    quotePrefix: context.prefix,
    quoteSuffix: context.suffix,
    textHash: hashText(chapter),
    start,
    end: start + quote.length,
    ...(block?.text ? { blockHash: hashText(block.text) } : {}),
  }
}
