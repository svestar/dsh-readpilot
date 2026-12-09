import { h } from '../../runtime.ts'

/**
 * Loading placeholders that match the shape of the content they stand in for.
 *
 * A skeleton is preferred over a "loading" line because it reserves the space
 * the real content will occupy, so the layout does not jump when data arrives.
 * `aria-hidden` keeps it out of the accessibility tree; the owning region
 * carries `aria-busy` instead.
 */

export interface SkeletonProps {
  /** Rendered as repeated bars. */
  lines?: number
  /** Optional trailing bar width in percent. */
  lastLineWidth?: number
}

export function SkeletonLines({ lines = 3, lastLineWidth = 60 }: SkeletonProps) {
  return h('div', { className: 'dsh-readpilot-skeleton-lines', 'aria-hidden': 'true' },
    Array.from({ length: lines }, (_, index) => h('span', {
      key: index,
      className: 'dsh-readpilot-skeleton-bar',
      style: index === lines - 1 ? { width: `${lastLineWidth}%` } : undefined,
    })))
}

/** Reading surface placeholder: heading plus paragraph bars. */
export function SkeletonPage() {
  return h('div', { className: 'dsh-readpilot-skeleton-page', 'aria-hidden': 'true' },
    h('span', { className: 'dsh-readpilot-skeleton-bar', style: { width: '42%', height: '18px' } }),
    h(SkeletonLines, { lines: 4 }),
    h(SkeletonLines, { lines: 4, lastLineWidth: 70 }),
    h(SkeletonLines, { lines: 3, lastLineWidth: 35 }))
}

/** Mark list placeholder: rows with a leading dot and two bars. */
export function SkeletonList({ count = 5 }: { count?: number }) {
  return h('div', { className: 'dsh-readpilot-skeleton-list', 'aria-hidden': 'true' },
    Array.from({ length: count }, (_, index) => h('div', { key: index, className: 'dsh-readpilot-skeleton-row' },
      h('span', { className: 'dsh-readpilot-skeleton-dot' }),
      h('span', { className: 'dsh-readpilot-skeleton-bar' }),
      h('span', { className: 'dsh-readpilot-skeleton-bar', style: { width: '30%' } }))))
}
