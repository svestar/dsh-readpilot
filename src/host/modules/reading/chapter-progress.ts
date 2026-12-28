import { chapterText, type Chapter } from './formats.ts'
import { BLOCK_SEPARATOR, blockOffsets } from './block-offsets.ts'

function weights(chapter: Chapter): number[] {
  return chapter.blocks.map(block => Math.max(1, block.text.length))
}

function position(chapter: Chapter, fraction: number): { index: number; offset: number } {
  const blockWeights = weights(chapter)
  const total = blockWeights.reduce((sum, weight) => sum + weight, 0)
  const target = Math.max(0, Math.min(1, fraction)) * total
  let before = 0
  let index = 0
  for (; index < blockWeights.length; index += 1) {
    const weight = blockWeights[index]
    if (target < before + weight || index === blockWeights.length - 1) break
    before += weight
  }
  const block = chapter.blocks[index]
  if (!block) return { index: 0, offset: 0 }
  const within = Math.max(0, Math.min(1, (target - before) / blockWeights[index]))
  const spans = blockOffsets(chapter.blocks)
  if (index >= spans.length) return { index: 0, offset: 0 }
  return {
    index,
    offset: (spans[index] ?? 0) + Math.round(within * block.text.length),
  }
}

/** 把旧章内比例投影到仍包含其内容的合并章节；找不到正文锚点时返回 undefined。 */
export function remapChapterFraction(oldChapter: Chapter, newChapter: Chapter, fraction: unknown): number | undefined {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction)) return undefined
  const oldText = oldChapter.blocks.map((block, index) => index ? `${BLOCK_SEPARATOR}${block.text}` : block.text).join('')
  const newText = chapterText(newChapter)
  const at = newText.indexOf(oldText)
  if (!oldText || at < 0) return undefined
  const oldPosition = position(oldChapter, fraction)
  const anchorOffset = at + oldPosition.offset
  const newOffsets = blockOffsets(newChapter.blocks)
  const newWeights = weights(newChapter)
  const newTotal = newWeights.reduce((sum, weight) => sum + weight, 0)
  if (newTotal <= 0) return undefined
  let newBlock = 0
  for (let index = 0; index < newOffsets.length; index += 1) {
    if (anchorOffset >= newOffsets[index]) newBlock = index
  }
  let before = 0
  for (let index = 0; index < newBlock; index += 1) before += newWeights[index]
  const offsetInBlock = Math.max(0, Math.min(newOffsets[newBlock + 1] === undefined
    ? newText.length - newOffsets[newBlock] : newOffsets[newBlock + 1] - BLOCK_SEPARATOR.length - newOffsets[newBlock],
    anchorOffset - newOffsets[newBlock]))
  return Math.max(0, Math.min(1, (before + offsetInBlock) / newTotal))
}
