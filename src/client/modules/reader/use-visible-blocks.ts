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
}: VisibleBlocksOptions): number[] {
  const [indexes, setIndexes] = React.useState<number[]>([])
  const keyRef = React.useRef('')
  const scopeRef = React.useRef(scopeKey)
  const collect = React.useCallback(() => {
    const next = [...visibleBlockIndices(containerRef.current)].sort((left, right) => left - right)
    const key = next.join(',')
    if (key === keyRef.current) return
    keyRef.current = key
    setIndexes(next)
  }, [containerRef])

  React.useEffect(() => {
    if (scopeRef.current !== scopeKey) {
      // Blocks from the previous book/chapter must not be paired with the new one.
      scopeRef.current = scopeKey
      keyRef.current = ''
      setIndexes([])
    }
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
  }, [collect, enabled, layoutReady, paged, pageEnd, pageStart, scopeKey])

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

  return indexes
}
