export const BLOCK_SEPARATOR = '\n\n'

export interface BlockReadSpan {
  /** Chapter character offset where the requested blocks start. */
  start: number
  /** Chapter character offset right after the requested blocks. */
  end: number
  blockStart: number
  blockEnd: number
}

/** `chapterText` joins blocks with a blank line, so offsets must use the same rule. */
export function blockOffsets(blocks: readonly { text: string }[]): number[] {
  const offsets: number[] = []
  let offset = 0
  for (const block of blocks) {
    offsets.push(offset)
    offset += block.text.length + BLOCK_SEPARATOR.length
  }
  return offsets
}

/** Map a 0-based inclusive block range to chapter character offsets. */
export function blockRangeOf(
  chapter: { blocks: readonly { text: string }[] },
  blockStart: unknown,
  blockEnd: unknown,
): BlockReadSpan | null {
  if (!Number.isInteger(blockStart) || !Number.isInteger(blockEnd)) return null
  const first = blockStart as number
  const last = blockEnd as number
  if (first < 0 || last < first || first >= chapter.blocks.length) return null
  const cappedEnd = Math.min(last, chapter.blocks.length - 1)
  const offsets = blockOffsets(chapter.blocks)
  return {
    start: offsets[first],
    end: offsets[cappedEnd] + chapter.blocks[cappedEnd].text.length,
    blockStart: first,
    blockEnd: cappedEnd,
  }
}

/** Block that contains a chapter character offset; separator gaps belong to the previous block. */
export function blockIndexAtOffset(blocks: readonly { text: string }[], offset: number): number {
  const offsets = blockOffsets(blocks)
  let index = 0
  for (let position = 0; position < offsets.length; position += 1) {
    if (offset >= offsets[position]) index = position
  }
  return index
}

/** First block with unread text at `offset`; separator gaps advance to the next block. */
export function nextBlockAtOffset(blocks: readonly { text: string }[], offset: number): number | null {
  const offsets = blockOffsets(blocks)
  for (let index = 0; index < blocks.length; index += 1) {
    if (offset < offsets[index] + blocks[index].text.length) return index
    if (index + 1 < blocks.length && offset < offsets[index + 1]) return index + 1
  }
  return null
}
