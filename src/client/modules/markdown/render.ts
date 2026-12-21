import { h } from '../../runtime.ts'
import { inline, safeImageSrc } from './inline.ts'
import { parseMarkdownBlocks } from '../../lib/helpers.ts'
import type { MarkdownBlock } from '../../lib/helpers.ts'

export { inline }

/** 选区是否落在译文节点内或与译文节点相交。 */
export function selectionTouchesTranslation(range: Range, container: Element): boolean {
  for (const node of container.querySelectorAll('[data-translation-index]')) {
    if (range.intersectsNode(node)) return true
  }
  return false
}

export function selectionAnchor(range: Range, container: Element): { blockIndex: number; offset: number } | null {
  const startNode = range.startContainer
  const element = startNode.nodeType === 1 ? startNode as Element : startNode.parentElement
  const block = element && typeof element.closest === 'function'
    ? element.closest('[data-block-index]')
    : null
  if (!block || !container.contains(block)) return null
  const blockIndex = Number(block.getAttribute('data-block-index'))
  if (!Number.isInteger(blockIndex) || blockIndex < 0) return null
  const before = range.cloneRange()
  before.selectNodeContents(block)
  before.setEnd(range.startContainer, range.startOffset)
  return { blockIndex, offset: before.toString().length }
}

function taskItem(block: MarkdownBlock, key: string, index: number): any {
  const checked = block.checked === true
  return h('div', {
    key,
    'data-block-index': index,
    className: 'dsh-readpilot-li dsh-readpilot-task',
    style: { paddingLeft: `${(block.indent ?? 0) * 16}px` },
  },
  h('input', { type: 'checkbox', checked, disabled: true, 'aria-label': checked ? 'checked' : 'unchecked' }),
  h('span', null, inline(block.text ?? '', key)))
}

export function renderBlocks(blocks: readonly MarkdownBlock[], prefix: string): any[] {  return blocks.map((block, index) => {
    const key = `${prefix}-${index}`
    if (block.type === 'footnote' && block.footnoteId) {
      const id = block.footnoteId.replace(/[^A-Za-z0-9_-]/g, '-')
      return h('div', {
        key,
        id: `dsh-readpilot-fn-${id}`,
        'data-block-index': index,
        className: 'dsh-readpilot-footnote',
      },
      h('span', { className: 'dsh-readpilot-footnote-id' }, `[${id}]`),
      h('span', null, inline(block.text ?? '', key)))
    }
    if (block.type === 'h') {
      const level = Math.min(6, Math.max(1, block.level ?? 3))
      return h(`h${level}`, { key, 'data-block-index': index }, inline(block.text ?? '', key))
    }
    if (block.type === 'code') {
      const language = block.lang && /^[A-Za-z0-9_+-]+$/.test(block.lang) ? block.lang : undefined
      return h('pre', { key, 'data-block-index': index },
        h('code', { className: language ? `language-${language}` : undefined }, block.text))
    }
    if (block.type === 'quote') {
      return h('blockquote', { key, 'data-block-index': index }, inline(block.text ?? '', key))
    }
    if (block.type === 'hr') {
      return h('hr', { key, 'data-block-index': index, className: 'dsh-readpilot-md-hr' })
    }
    if (block.type === 'image' && block.src) {
      const src = safeImageSrc(block.src)
      const alt = block.alt ?? block.text ?? ''
      return h('figure', { key, 'data-block-index': index, className: 'dsh-readpilot-figure' },
        src ? h('img', { src, alt, loading: 'lazy' }) : null,
        alt ? h('figcaption', null, alt) : null)
    }
    if (block.type === 'table' && block.rows?.length) {
      const [header, ...body] = block.rows
      return h('table', { key, 'data-block-index': index, className: 'dsh-readpilot-table' },
        h('thead', null,
          h('tr', null, header.map((cell, cellIndex) =>
            h('th', { key: `${key}-h-${cellIndex}` }, inline(cell, `${key}-h-${cellIndex}`))))),
        body.length
          ? h('tbody', null, body.map((row, rowIndex) =>
            h('tr', { key: `${key}-${rowIndex}` }, row.map((cell, cellIndex) =>
              h('td', { key: `${key}-${rowIndex}-${cellIndex}` }, inline(cell, `${key}-${rowIndex}-${cellIndex}`))))))
          : null)
    }
    if (block.type === 'li' && (block.checked === true || block.checked === false)) {
      return taskItem(block, key, index)
    }
    if (block.type === 'li') {
      return h('div', {
        key,
        'data-block-index': index,
        className: 'dsh-readpilot-li',
        style: { paddingLeft: `${(block.indent ?? 0) * 16}px` },
      },
      h('span', { className: 'dsh-readpilot-li-marker' }, block.ordered ? `${block.index}.` : '•'),
      h('span', null, inline(block.text ?? '', key)))
    }
    return h('p', { key, 'data-block-index': index }, inline(block.text ?? '', key))
  })
}

/** Attach one translated paragraph after each rendered block, without touching the original text. */
export function renderBlocksWithTranslations(
  blocks: readonly MarkdownBlock[],
  prefix: string,
  translations: Record<number, { text: string; loading: boolean; error: string }>,
  loadingLabel: string,
  showLoading = true,
): any[] {
  const nodes = renderBlocks(blocks, prefix)
  return nodes.flatMap((node, index) => {
    const translation = translations[index]
    if (!translation) return [node]
    if (translation.loading && !showLoading) return [node]
    const body = translation.loading
      ? h('span', { className: 'dsh-readpilot-block-translation-loading' }, loadingLabel)
      : translation.error
        ? h('span', { className: 'dsh-readpilot-block-translation-error' }, translation.error)
        : h('span', { className: 'dsh-readpilot-block-translation-text' }, translation.text)
    return [
      node,
      h('div', {
        key: `${prefix}-${index}-translation`,
        className: 'dsh-readpilot-block-translation',
        'data-translation-index': index,
      }, body),
    ]
  })
}

export function MarkdownMessage({ text, prefix }: { text: string; prefix: string }) {
  return h('div', { className: 'dsh-readpilot-md' }, renderBlocks(parseMarkdownBlocks(text), prefix))
}
