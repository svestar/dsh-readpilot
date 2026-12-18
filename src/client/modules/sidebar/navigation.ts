import type { ComposerInputActions, Visual } from '../../lib/types.ts'
import { blockJumpFraction } from '../../lib/helpers.ts'
import { blocksText } from '../reader/anchor.ts'
import { quoteDraft } from '../reader/SelectionNote.ts'

export function preserveSidebarVisual(
  previous: Visual | null,
  next: Visual | null,
  bookChanged: boolean,
  followProgress = false,
): Visual | null {
  if (bookChanged || previous === null) return next
  if (previous.kind === 'pdf') {
    if (!followProgress || next?.kind !== 'pdf' || next.page === previous.page) return previous
    return { ...previous, page: next.page }
  }
  if (previous.kind === 'epub' && next?.kind === 'epub' && next.href === previous.href) return previous
  return next
}

/** 侧栏会话进度指纹：只有进度字段真的变化时才跟随进度移动 PDF 页。 */
export function sidebarProgressKey(progress: {
  chapterId?: string
  chapterFraction?: number
  percent?: number
} | null | undefined): string {
  if (!progress) return ''
  return `${progress.chapterId ?? ''}\u0000${progress.chapterFraction ?? ''}\u0000${progress.percent ?? ''}`
}

export interface SidebarProgressIntent {
  /** 每次用户导航递增；定时器只提交捕获到的最新 token。 */
  token: number
  pending: boolean
  /** 待写意图绑定到的书；换书时清除旧意图。 */
  bookId?: string
}

export function markSidebarProgressIntent(intent: SidebarProgressIntent): void {
  intent.token += 1
  intent.pending = true
  intent.bookId = undefined
}

export function clearSidebarProgressIntent(intent: SidebarProgressIntent): void {
  intent.token += 1
  intent.pending = false
  intent.bookId = undefined
}

export function chapterFractionForOffset(
  blocks: ReadonlyArray<{ text: string }> | null | undefined,
  offset: number | null,
): number | null {
  if (offset === null || !Number.isFinite(offset)) return null
  // offsetInChapter 把块间分隔的 \n\n 计入章节文本，分母必须与 blocksText 一致。
  const chars = blocksText(blocks).length
  if (chars <= 0) return null
  return Math.max(0, Math.min(1, offset / chars))
}

/**
 * 渲染后消费侧栏的待跳转块。块还没出现时返回 false，调用方保留 pending 等下一次渲染重试。
 */
export function consumePendingBlock(
  pending: { blockIndex: number; blockOffset: number } | null,
  root: Element | null,
  goToBlock: (blockIndex: number, fraction: number) => void,
): boolean {
  if (!pending) return false
  const block = root?.querySelector(`[data-block-index="${pending.blockIndex}"]`) ?? null
  if (!block) return false
  goToBlock(pending.blockIndex, blockJumpFraction(pending.blockOffset, block.textContent?.length ?? 0))
  return true
}


export interface SidebarBook {
  bookId: string
  title: string
  format: 'txt' | 'md' | 'epub' | 'pdf'
}

export type SidebarMode = 'text' | 'original'

/** PDF 原版与扫描版目录按页跳转；文本重排与其他格式按章节跳转。 */
export function tocUsesPages(format: SidebarBook['format'], mode: SidebarMode, scanOnly: boolean): boolean {
  return format === 'pdf' && (mode === 'original' || scanOnly)
}

/** 侧栏打开时的模式跟主阅读器一致：本书启用重排才用文字，扫描版只能原版。 */
export function sidebarModeFor(reflow: boolean, scanOnly: boolean): SidebarMode {
  return reflow && !scanOnly ? 'text' : 'original'
}

/**
 * Put a selected passage into the session composer.
 * @param actions - the session's composer actions, when the host provides them.
 * @param text - selected reader text.
 * @returns whether the quote reached the composer.
 */
export function prefillCompanionQuote(actions: ComposerInputActions | null | undefined, text: string): boolean {
  const quote = text.trim()
  if (!quote) return false
  try {
    if (actions?.insertQuote?.(quote)) return true
  } catch {
    // Older or busy composers fall through to the plain draft write.
  }
  try {
    actions?.setDraft?.(quoteDraft(quote))
  } catch {
    return false
  }
  return typeof actions?.setDraft === 'function'
}
