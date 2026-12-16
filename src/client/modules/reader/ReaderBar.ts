import { Tooltip, h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import type { BookFormat } from '../../../shared/book-format.ts'
import type { PageLayout, ReaderMode } from './paging.ts'
import type { TextFn } from '../../lib/types.ts'

interface ReaderBarProps {
  t: TextFn
  format: BookFormat
  mode: ReaderMode
  layout: PageLayout
  chapterIndex: number
  chapterTotal: number
  pageStart: number
  pageEnd: number
  pageTotal: number
  percent?: number
  reflow?: boolean
  canPrev: boolean
  canNext: boolean
  onPrev: () => void
  onNext: () => void
  pageInput?: string
  setPageInput?: (value: string) => void
  onPageCommit?: (page: number) => void
  zoom?: number
  onZoom?: (delta: number) => void
  onHistory?: () => void
  onBookmark?: () => void
  bookmarkActive?: boolean
  translationControl?: any
}

export function ReaderBar({
  t,
  format,
  mode,
  layout,
  chapterIndex,
  chapterTotal,
  pageStart,
  pageEnd,
  pageTotal,
  percent,
  reflow,
  canPrev,
  canNext,
  onPrev,
  onNext,
  pageInput,
  setPageInput,
  onPageCommit,
  zoom,
  onZoom,
  onHistory,
  onBookmark,
  bookmarkActive = false,
  translationControl,
}: ReaderBarProps) {
  const paged = mode === 'paged'
  const prevLabel = t(paged ? 'pagePrev' : 'chapterPrev')
  const nextLabel = t(paged ? 'pageNext' : 'chapterNext')
  const numericPage = paged && Boolean(onPageCommit) && pageInput !== undefined
  const percentText = percent === undefined ? '' : ` · ${Math.round(percent)}%`
  const pdfOriginal = format === 'pdf' && !reflow
  const range = pageEnd > pageStart ? `–${pageEnd}` : ''
  const pagePosition = paged
    ? pdfOriginal
      ? `PDF ${pageStart}${range} / ${pageTotal}${percentText}`
      : `${pageStart}${range} / ${pageTotal}${percentText}`
      : `${chapterIndex + 1} / ${chapterTotal}${percentText}`
  const pageControl = numericPage
    ? h('div', { className: 'dsh-readpilot-bar-group' },
      h('input', {
        className: 'dsh-readpilot-page-input',
        type: 'number',
        min: 1,
        max: Math.max(1, pageTotal),
        value: pageInput,
        title: t('page'),
        'aria-label': t('page'),
        onChange: (event: any) => setPageInput?.(event.target.value),
        onKeyDown: (event: any) => {
          if (event.key !== 'Enter') return
          const page = Number(pageInput)
          if (Number.isFinite(page)) onPageCommit?.(page)
        },
        onBlur: () => {
          const page = Number(pageInput)
          if (!Number.isFinite(page) || page < 1 || page > pageTotal) {
            setPageInput?.(String(pageStart))
            return
          }
          onPageCommit?.(page)
        },
      }),
      h('span', { className: 'dsh-readpilot-bar-position' }, `/ ${pageTotal}${percentText}`))
    : h('span', { className: 'dsh-readpilot-bar-position', title: t(paged ? 'page' : 'chapter') }, pagePosition)
  const zoomControl = zoom !== undefined && onZoom && (format !== 'pdf' || !reflow)
    ? h('div', { className: 'dsh-readpilot-bar-group dsh-readpilot-bar-zoom' },
      h(Tooltip, { label: t('zoomOut'), side: 'bottom', delayMs: 300 },
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-secondary dsh-readpilot-bar-btn',
          'aria-label': t('zoomOut'),
          onClick: () => onZoom(-0.25),
        }, h(Icon, { name: 'minus' }))),
      h('span', { className: 'dsh-readpilot-bar-position' }, `${Math.round(zoom * 100)}%`),
      h(Tooltip, { label: t('zoomIn'), side: 'bottom', delayMs: 300 },
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-secondary dsh-readpilot-bar-btn',
          'aria-label': t('zoomIn'),
          onClick: () => onZoom(0.25),
        }, h(Icon, { name: 'plus' }))))
    : null
  const historyControl = onHistory
    ? h(Tooltip, { label: t('actionHistory'), side: 'bottom', delayMs: 300 },
      h('button', {
        type: 'button',
        className: 'dsh-readpilot-secondary dsh-readpilot-bar-btn',
        'aria-label': t('actionHistory'),
        onClick: onHistory,
      }, t('actionHistoryShort')))
    : null
  const historyAction = historyControl
    ? h('div', { className: 'dsh-readpilot-bar-group dsh-readpilot-bar-history' }, historyControl)
    : null
  const bookmarkControl = onBookmark
    ? h(Tooltip, {
      label: bookmarkActive ? t('removeBookmark') : t('bookmark'),
      side: 'bottom',
      delayMs: 300,
    },
      h('button', {
        type: 'button',
        className: 'dsh-readpilot-secondary dsh-readpilot-bar-btn dsh-readpilot-bar-bookmark',
        'aria-label': bookmarkActive ? t('removeBookmark') : t('bookmark'),
        'aria-pressed': bookmarkActive ? 'true' : 'false',
        'data-active': bookmarkActive ? 'true' : 'false',
        onClick: onBookmark,
      }, h(Icon, { name: 'bookmark' })))
    : null
  return h('div', {
    className: 'dsh-readpilot-bar',
    'data-mode': mode,
    'data-format': format,
    'data-layout': layout,
  },
    h('div', { className: 'dsh-readpilot-bar-group dsh-readpilot-bar-nav' },
      h(Tooltip, { label: prevLabel, side: 'bottom', delayMs: 300 },
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-secondary dsh-readpilot-bar-btn',
          'aria-label': prevLabel,
          disabled: !canPrev,
          onClick: onPrev,
        }, h(Icon, { name: 'chevron-left' }))),
      h(Tooltip, { label: nextLabel, side: 'bottom', delayMs: 300 },
        h('button', {
          type: 'button',
          className: 'dsh-readpilot-secondary dsh-readpilot-bar-btn',
          'aria-label': nextLabel,
          disabled: !canNext,
          onClick: onNext,
        }, h(Icon, { name: 'chevron-right' })))),
    h('div', { className: 'dsh-readpilot-bar-group dsh-readpilot-bar-page' }, pageControl),
    h('div', { className: 'dsh-readpilot-bar-group dsh-readpilot-bar-actions' },
      bookmarkControl,
      zoomControl,
      translationControl,
      historyAction))
}
