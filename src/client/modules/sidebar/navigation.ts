import type { ComposerInputActions, Screen, Visual } from '../../lib/types.ts'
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
export function sidebarProgressKey(progress: { chapterId?: string; chapterFraction?: number; percent?: number } | null | undefined): string {
  if (!progress) return ''
  return `${progress.chapterId ?? ''}\u0000${progress.chapterFraction ?? ''}\u0000${progress.percent ?? ''}`
}

export interface SidebarProgressTarget {
  bookId: string
  chapterId: string
  /** 目标页（PDF 原版）或目标章内位置快照；省略时按目标章节落定后的进度提交。 */
  page?: number
  chapterFraction?: number
}

export interface SidebarProgressIntent {
  /** 每次用户导航递增；定时器只提交捕获到的最新 token。 */
  token: number
  /** 用户导航代次：清除待写意图不回退；在途会话跟随据此丢弃旧结果。 */
  navigation?: number
  pending: boolean
  /** 用户导航固定的目标书与目标章节；旧渲染不匹配时忽略但不丢意图。 */
  target?: SidebarProgressTarget
}

export function markSidebarProgressIntent(intent: SidebarProgressIntent, target?: SidebarProgressTarget): void {
  intent.token += 1
  intent.navigation = (intent.navigation ?? 0) + 1
  intent.pending = true
  intent.target = target
}

export function clearSidebarProgressIntent(intent: SidebarProgressIntent): void {
  intent.token += 1
  intent.pending = false
  intent.target = undefined
}

/** 侧栏滚轮与分页器共用翻页阈值；阈值内、修饰键滚轮不代表导航。 */
export const SIDEBAR_WHEEL_THRESHOLD = 40

export interface SidebarWheelEventLike {
  deltaY: number
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
}

/** 累计滚轮位移，达到阈值时返回翻页方向并清零；修饰键与零位移不翻页。 */
export function wheelTurnDirection(
  state: { accumulated: number },
  event: SidebarWheelEventLike,
  resetOnDirection = false,
): -1 | 1 | null {
  if (event.ctrlKey || event.metaKey || event.altKey || !event.deltaY) return null
  if (resetOnDirection && state.accumulated !== 0 && (state.accumulated > 0) !== (event.deltaY > 0)) state.accumulated = 0
  state.accumulated += event.deltaY
  if (Math.abs(state.accumulated) < SIDEBAR_WHEEL_THRESHOLD) return null
  const direction: -1 | 1 = state.accumulated > 0 ? 1 : -1
  state.accumulated = 0
  return direction
}

export interface SidebarTextTurnInput {
  bookId: string
  chapterId: string
  page: number
  pageCount: number
  previousChapterId: string | null
  nextChapterId: string | null
  direction: -1 | 1
}

/** 文本分页翻页的实际目标章节；边界无下一页时返回 null。 */
export function textTurnTarget(input: SidebarTextTurnInput): SidebarProgressTarget | null {
  const count = Math.max(1, Math.floor(input.pageCount) || 1)
  const raw = Number.isFinite(input.page) ? Math.floor(input.page) : 0
  const page = Math.max(0, Math.min(raw, count - 1))
  if (input.direction > 0) {
    if (page < count - 1) return { bookId: input.bookId, chapterId: input.chapterId }
    return input.nextChapterId ? { bookId: input.bookId, chapterId: input.nextChapterId, chapterFraction: 0 } : null
  }
  if (page > 0) return { bookId: input.bookId, chapterId: input.chapterId }
  return input.previousChapterId ? { bookId: input.bookId, chapterId: input.previousChapterId, chapterFraction: 1 } : null
}

export function sidebarTextTurnTarget(
  screen: Screen,
  pager: { page: number; pageCount: number; layoutReady: boolean },
  direction: -1 | 1,
): SidebarProgressTarget | null {
  if (screen.kind !== 'book' || !pager.layoutReady) return null
  const toc = screen.detail.toc
  const index = toc.findIndex(item => item.id === screen.content.chapterId)
  return textTurnTarget({
    bookId: screen.detail.book.id,
    chapterId: screen.content.chapterId,
    page: pager.page,
    pageCount: pager.pageCount,
    previousChapterId: index > 0 ? toc[index - 1].id : null,
    nextChapterId: index >= 0 ? toc[index + 1]?.id ?? null : null,
    direction,
  })
}

/** PDF 原版翻页/跳页后的目标页与对应章节；页码未变化时返回 null。 */
export function sidebarPdfTarget(
  screen: Screen,
  page: number,
  delta: number,
  pageCount: number,
): SidebarProgressTarget | null {
  if (screen.kind !== 'book' || !Number.isFinite(delta) || delta === 0) return null
  const count = Number.isFinite(pageCount) && pageCount >= 1 ? Math.floor(pageCount) : 0
  const raw = Math.floor(page) || 1
  const current = Math.max(1, count > 0 ? Math.min(raw, count) : raw)
  const next = Math.max(1, count > 0 ? Math.min(current + delta, count) : current + delta)
  if (next === current) return null
  const chapterId = screen.detail.toc.find(item => item.page === next)?.id ?? screen.content.chapterId
  return { bookId: screen.detail.book.id, chapterId, page: next }
}

export interface EpubTurnInput {
  bookId: string
  chapterId: string
  page: number
  pageCount: number
  measured: boolean
  toc: ReadonlyArray<{ id: string }>
  direction: -1 | 1
}

/** EPUB 分页翻页/跨章的实际目标；未测量或已在书两端时返回 null。 */
export function epubTurnTarget(input: EpubTurnInput): SidebarProgressTarget | null {
  if (!input.measured) return null
  const next = input.page + input.direction
  if (next >= 0 && next < input.pageCount) return { bookId: input.bookId, chapterId: input.chapterId }
  const index = input.toc.findIndex(item => item.id === input.chapterId)
  const chapter = index >= 0 ? input.toc[index + input.direction] : undefined
  return chapter ? { bookId: input.bookId, chapterId: chapter.id } : null
}

export function sidebarEpubTurnTarget(
  screen: Screen,
  state: { page: number; pageCount: number; measured: boolean },
  direction: -1 | 1,
): SidebarProgressTarget | null {
  if (screen.kind !== 'book') return null
  return epubTurnTarget({
    bookId: screen.detail.book.id,
    chapterId: screen.content.chapterId,
    page: state.page,
    pageCount: state.pageCount,
    measured: state.measured,
    toc: screen.detail.toc,
    direction,
  })
}

export interface SidebarWheelTargetInput {
  event: SidebarWheelEventLike & { target?: unknown }
  screen: Screen
  mode: SidebarMode
  visual: Visual | null
  textPager: { page: number; pageCount: number; layoutReady: boolean }
  pageCount: number
  wheels: { text: { accumulated: number }; pdf: { accumulated: number } }
}

function inside(target: unknown, selector: string): boolean {
  const element = target as { closest?: (selector: string) => unknown } | null
  return typeof element?.closest === 'function' && Boolean(element.closest(selector))
}

/** 滚轮只在确实会翻页时返回导航目标；阈值内、边界、修饰键与弹层滚轮返回 null。 */
export function sidebarWheelTarget(input: SidebarWheelTargetInput): SidebarProgressTarget | null {
  const { event, screen } = input
  if (screen.kind !== 'book' || inside(event.target, '.dsh-readpilot-sidebar-toc-layer, [role="dialog"]')) return null
  if (input.mode === 'text') {
    if (!inside(event.target, '.dsh-readpilot-page-frame')) return null
    const direction = wheelTurnDirection(input.wheels.text, event)
    return direction ? sidebarTextTurnTarget(screen, input.textPager, direction) : null
  }
  if (input.visual?.kind !== 'pdf' || !inside(event.target, '.dsh-readpilot-visual')) return null
  const direction = wheelTurnDirection(input.wheels.pdf, event, true)
  return direction ? sidebarPdfTarget(screen, input.visual.page, direction, input.pageCount) : null
}
export interface SidebarNavigationInput {
  intent: SidebarProgressIntent
  screen: Screen
  mode: SidebarMode
  visual: Visual | null
  textPager: { page: number; pageCount: number; layoutReady: boolean; goPage: (delta: number) => void }
  pageCount: number
  epub: { page: number; pageCount: number; measured: boolean; goPage: (delta: number) => void }
  pdf: { step: (delta: number) => void; jump: (page: number) => void }
}
/** 把侧栏按钮/滚轮的实际导航目标写入进度意图，再执行分页动作。 */
export function sidebarNavigation(input: SidebarNavigationInput) {
  const mark = (target: SidebarProgressTarget | null): boolean => {
    if (!target) return false
    markSidebarProgressIntent(input.intent, target)
    return true
  }
  const page = input.visual?.kind === 'pdf' ? input.visual.page : 0
  return {
    text: (direction: -1 | 1) => { if (mark(sidebarTextTurnTarget(input.screen, input.textPager, direction))) input.textPager.goPage(direction) },
    pdf: (delta: number) => { if (mark(sidebarPdfTarget(input.screen, page, delta, input.pageCount))) input.pdf.step(delta) },
    pdfPage: (next: number) => { if (mark(sidebarPdfTarget(input.screen, page, next - page, input.pageCount))) input.pdf.jump(next) },
    epub: (direction: -1 | 1) => { if (mark(sidebarEpubTurnTarget(input.screen, input.epub, direction))) input.epub.goPage(direction) },
    wheel: (event: SidebarWheelEventLike & { target?: unknown }, wheels: { text: { accumulated: number }; pdf: { accumulated: number } }) => mark(sidebarWheelTarget({ event, screen: input.screen, mode: input.mode, visual: input.visual, textPager: input.textPager, pageCount: input.pageCount, wheels })),
  }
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
