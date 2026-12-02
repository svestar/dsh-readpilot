import type { VisibleReadingBlock, VisibleReadingContext } from '../../../shared/contracts/companion.ts'

/** Total characters the visible page may add to one `reader_context` call. */
export const VISIBLE_TEXT_BUDGET = 2400
const BLOCK_SEPARATOR = '\n\n'

export interface VisibleChapterInput {
  id: string
  title: string
  blocks: readonly { text: string }[]
}

function budgetOf(value: number | undefined): number {
  if (!Number.isFinite(value) || (value as number) <= 0) return VISIBLE_TEXT_BUDGET
  return Math.floor(value as number)
}

/** `chapterText` joins blocks with a blank line, so offsets must use the same rule. */
function blockOffsets(blocks: readonly { text: string }[]): number[] {
  const offsets: number[] = []
  let offset = 0
  for (const block of blocks) {
    offsets.push(offset)
    offset += block.text.length + BLOCK_SEPARATOR.length
  }
  return offsets
}

/**
 * Build the text of the blocks the user can currently see.
 *
 * Indexes come from the reader DOM (`data-block-index`), so they match the
 * parsed chapter blocks. Text is cut at a character budget; the caller decides
 * how to present a truncated page.
 */
export function buildVisibleContext(
  bookId: string,
  chapter: VisibleChapterInput,
  indexes: readonly number[],
  maxChars?: number,
): VisibleReadingContext | null {
  const wanted = [...new Set(indexes
    .filter(index => Number.isInteger(index) && index >= 0 && index < chapter.blocks.length))]
    .sort((left, right) => left - right)
  if (wanted.length === 0) return null

  const budget = budgetOf(maxChars)
  const offsets = blockOffsets(chapter.blocks)
  const blocks: VisibleReadingBlock[] = []
  const parts: string[] = []
  let characters = 0
  let omittedBlocks = 0
  let truncated = false

  for (let position = 0; position < wanted.length; position += 1) {
    const blockIndex = wanted[position]
    const block = chapter.blocks[blockIndex]
    const separator = parts.length > 0 ? BLOCK_SEPARATOR.length : 0
    const room = budget - characters - separator
    if (room <= 0) {
      omittedBlocks = wanted.length - position
      truncated = true
      break
    }
    const piece = block.text.slice(0, room)
    if (piece.length > 0 || block.text.length === 0) {
      if (separator > 0) parts.push(BLOCK_SEPARATOR)
      parts.push(piece)
      characters += separator + piece.length
      blocks.push({
        blockIndex,
        locator: `${bookId}:${chapter.id}:${offsets[blockIndex]}`,
        characters: piece.length,
      })
    }
    if (piece.length < block.text.length) {
      omittedBlocks = wanted.length - position - 1
      truncated = true
      break
    }
  }

  return {
    chapterId: chapter.id,
    chapterTitle: chapter.title,
    blocks,
    text: parts.join(''),
    characters,
    truncated,
    omittedBlocks,
  }
}
