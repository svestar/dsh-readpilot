import { h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import type { TextFn } from '../../lib/types.ts'

interface SearchMatchNavProps {
  t: TextFn
  total: number
  /** 当前项序号；-1 表示还没有选中任何命中，计数显示为 0。 */
  ordinal: number
  onStep: (delta: number) => void
}

/** 正文命中的计数与逐项跳转按钮。 */
export function SearchMatchNav({ t, total, ordinal, onStep }: SearchMatchNavProps) {
  return h('div', { className: 'dsh-readpilot-search-nav' },
    h('span', { className: 'dsh-readpilot-search-count' },
      total > 0 ? `${ordinal + 1}/${total}` : t('searchNoChapterMatch')),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-icon-btn',
      title: t('searchPrevMatch'),
      'aria-label': t('searchPrevMatch'),
      disabled: total === 0,
      onClick: () => onStep(-1),
    }, h(Icon, { name: 'chevron-up' })),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-icon-btn',
      title: t('searchNextMatch'),
      'aria-label': t('searchNextMatch'),
      disabled: total === 0,
      onClick: () => onStep(1),
    }, h(Icon, { name: 'chevron-down' })))
}
