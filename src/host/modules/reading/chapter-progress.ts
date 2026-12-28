import { chapterText, type Chapter } from './formats.ts'
import { BLOCK_SEPARATOR, blockOffsets } from './block-offsets.ts'

function weights(chapter: Chapter): number[] {
  return chapter.blocks.map(block => Math.max(1, block.text.length))
}

function anchorPosition(blockWeights: readonly number[], fraction: number): { index: number; within: number } {
  const total = blockWeights.reduce((sum, weight) => sum + weight, 0)
  const target = Math.max(0, Math.min(1, fraction)) * total
  let before = 0
  let index = 0
  for (; index < blockWeights.length; index += 1) {
    const weight = blockWeights[index]
    if (target < before + weight || index === blockWeights.length - 1) break
    before += weight
  }
  const weight = blockWeights[index]
  if (weight === undefined) return { index: 0, within: 0 }
  return { index, within: Math.max(0, Math.min(1, (target - before) / weight)) }
}

function position(chapter: Chapter, fraction: number): { index: number; offset: number } {
  const blockWeights = weights(chapter)
  const at = anchorPosition(blockWeights, fraction)
  const index = at.index
  const block = chapter.blocks[index]
  if (!block) return { index: 0, offset: 0 }
  const spans = blockOffsets(chapter.blocks)
  if (index >= spans.length) return { index: 0, offset: 0 }
  return {
    index,
    offset: (spans[index] ?? 0) + Math.round(at.within * block.text.length),
  }
}

/** 整章正文不连续时，按顺序把旧章的块锚定到新章同名块；任一旧块找不到时返回 undefined。 */
function anchorBlocks(oldChapter: Chapter, newChapter: Chapter): number[] | undefined {
  const anchors: number[] = []
  let from = 0
  for (const oldBlock of oldChapter.blocks) {
    const at = newChapter.blocks.findIndex((block, index) => index >= from && block.text === oldBlock.text)
    if (at < 0) return undefined
    anchors.push(at)
    from = at + 1
  }
  return anchors
}

/** 把旧章内比例投影到仍包含其内容的合并章节：优先整章连续正文，不连续时按旧块序列锚定；找不到锚点时返回 undefined。 */
export function remapChapterFraction(oldChapter: Chapter, newChapter: Chapter, fraction: unknown): number | undefined {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction)) return undefined
  const newWeights = weights(newChapter)
  const newTotal = newWeights.reduce((sum, weight) => sum + weight, 0)
  if (newTotal <= 0 || oldChapter.blocks.length === 0) return undefined
  const oldText = oldChapter.blocks.map((block, index) => index ? `${BLOCK_SEPARATOR}${block.text}` : block.text).join('')
  const newText = chapterText(newChapter)
  const at = newText.indexOf(oldText)
  if (oldText && at >= 0) {
    const oldPosition = position(oldChapter, fraction)
    const anchorOffset = at + oldPosition.offset
    const newOffsets = blockOffsets(newChapter.blocks)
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
  const anchors = anchorBlocks(oldChapter, newChapter)
  if (anchors) {
    const oldWeights = weights(oldChapter)
    const at = anchorPosition(oldWeights, fraction)
    const mapped = anchors[at.index]
    if (mapped === undefined) return undefined
    let before = 0
    for (let index = 0; index < mapped; index += 1) before += newWeights[index]
    return Math.max(0, Math.min(1, (before + at.within * newWeights[mapped]) / newTotal))
  }
  return undefined
}
