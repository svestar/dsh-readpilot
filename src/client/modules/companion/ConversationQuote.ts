import { h } from '../../runtime.ts'
import { Icon } from '../common/icons.ts'
import type { TextFn } from '../../lib/types.ts'

interface QuoteCardProps {
  t: TextFn
  text: string
  onRemove: () => void
}

/** 输入区上方的引用卡片：只展示引用，移除后这次提问不再带它。 */
export function QuoteCard({ t, text, onRemove }: QuoteCardProps) {
  return h('div', { className: 'dsh-readpilot-chat-quote' },
    h('span', { className: 'dsh-readpilot-chat-quote-label' }, t('quoteCardTitle')),
    h('span', { className: 'dsh-readpilot-chat-quote-text' }, text),
    h('button', {
      type: 'button',
      className: 'dsh-readpilot-icon-action dsh-readpilot-chat-quote-remove',
      title: t('quoteRemove'),
      'aria-label': t('quoteRemove'),
      onClick: onRemove,
    }, h(Icon, { name: 'close' })))
}
