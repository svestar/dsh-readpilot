import { React } from '../../runtime.ts'
import { visibleBlockIndices } from './block-visibility.ts'

interface VisibleBlocksOptions {
  containerRef: { current: HTMLElement | null }
  /** Book + chapter the blocks must belong to; changing it drops the old indexes. */
  scopeKey: string
  enabled: boolean
  paged: boolean
  layoutReady: boolean
  pageStart: number
  pageEnd: number
}

export interface VisibleBlocksCollection {
  scopeKey: string
  pageKey: string
  indexes: readonly number[]
}

/** Stable empty value so callers do not re-render on every publish decision. */
export const NO_VISIBLE_BLOCKS: readonly number[] = []

/**
 * Whether a collection may be published as the current page.
 *
 * A collection only describes the book/chapter and page it was read from; once
 * any of those change the old indexes must not be paired with the new position,
 * so they are withheld until the next collection finishes.
 */
export function publishedVisibleBlocks(input: {
  enabled: boolean
  paged: boolean
  layoutReady: boolean
  scopeKey: string
  pageKey: string
  collected: VisibleBlocksCollection
}): readonly number[] {
  if (!input.enabled || !input.scopeKey) return NO_VISIBLE_BLOCKS
  if (input.paged && !input.layoutReady) return NO_VISIBLE_BLOCKS
  if (input.collected.scopeKey !== input.scopeKey) return NO_VISIBLE_BLOCKS
  // Scroll mode always collects with an empty page key, so this also catches
  // switching between paged and scroll before the first recollect.
  if (input.collected.pageKey !== input.pageKey) return NO_VISIBLE_BLOCKS
  return input.collected.indexes
}

const SCROLL_DEBOUNCE = 300

/**
 * Block indexes the user can see right now.
 *
 * Paged mode re-reads after each layout/page change; scroll mode debounces the
 * scroll event so the session context is not written on every frame.
 */
export function useVisibleBlocks({
  containerRef,
  scopeKey,
  enabled,
  paged,
  layoutReady,
  pageStart,
  pageEnd,
}: VisibleBlocksOptions): readonly number[] {
  const pageKey = paged ? `${pageStart}:${pageEnd}` : ''
  const wantedRef = React.useRef({ scopeKey, pageKey })
  wantedRef.current = { scopeKey, pageKey }
  const [collected, setCollected] = React.useState<VisibleBlocksCollection>({
    scopeKey: '',
    pageKey: '',
    indexes: [],
  })
  const keyRef = React.useRef('')
  const collect = React.useCallback(() => {
    const target = wantedRef.current
    const next = [...visibleBlockIndices(containerRef.current)].sort((left, right) => left - right)
    const key = `${target.scopeKey}\u0000${target.pageKey}\u0000${next.join(',')}`
    if (key === keyRef.current) return
    keyRef.current = key
    setCollected({ ...target, indexes: next })
  }, [containerRef])

  React.useEffect(() => {
    if (!enabled || !scopeKey) return
    // A paged layout still measuring reports blocks from the previous layout.
    if (paged && !layoutReady) return
    let first = 0
    let second = 0
    if (typeof requestAnimationFrame === 'function') {
      first = requestAnimationFrame(() => {
        second = requestAnimationFrame(collect)
      })
      return () => {
        cancelAnimationFrame(first)
        if (second) cancelAnimationFrame(second)
      }
    }
    collect()
    return undefined
  }, [collect, enabled, layoutReady, pageEnd, pageStart, paged, scopeKey])

  React.useEffect(() => {
    if (!enabled || paged) return
    const container = containerRef.current
    if (!container) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const onScroll = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(collect, SCROLL_DEBOUNCE)
    }
    container.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      container.removeEventListener('scroll', onScroll)
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [collect, containerRef, enabled, paged, scopeKey])

  return publishedVisibleBlocks({ enabled, paged, layoutReady, scopeKey, pageKey, collected })
}
