import { h } from '../../runtime.ts'
import { readerToolResultText } from '../reader/ReaderToolView.ts'
import type { TextFn } from '../../lib/types.ts'

/** 结果里当作「关键结果」展示的字段，按顺序取第一个非空字符串。 */
const KEY_RESULT_FIELDS = ['message', 'state'] as const

/** 展开区保留的最大字符数，与其他工具卡的原始文本上限一致。 */
const DETAIL_LIMIT = 4000

/** 返回动作回执、因此折叠成单行摘要的工具。 */
export const RECEIPT_TOOL_NAMES: readonly string[] = [
  'reader_goto',
  'reader_open_panel',
  'reader_select',
  'reader_mark',
  'reader_note',
  'reader_bookmark',
  'reader_action',
]

function parseOrRaw(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/** 折叠行里的关键结果：优先宿主写好的回执文案，其次是动作状态。 */
export function receiptKeyResult(text: string): string {
  const value = parseOrRaw(text)
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return ''
  const record = value as Record<string, unknown>
  for (const field of KEY_RESULT_FIELDS) {
    const candidate = record[field]
    if (typeof candidate === 'string' && candidate !== '') return candidate
  }
  return ''
}

/** 展开区内容：调用参数与结果一起按 JSON 排版，超长时截断。 */
export function receiptDetail(argsRaw: string, resultText: string): string {
  const detail: Record<string, unknown> = {}
  if (argsRaw !== '') detail.args = parseOrRaw(argsRaw)
  if (resultText !== '') detail.result = parseOrRaw(resultText)
  return JSON.stringify(detail, null, 2).slice(0, DETAIL_LIMIT)
}

/** 宿主在每个阶段都带 `toolName`；缺失时退回调用块自己的名字。 */
function toolNameOf(toolName: unknown, block: any): string {
  if (typeof toolName === 'string' && toolName !== '') return toolName
  const name = block?.call?.name ?? block?.name
  return typeof name === 'string' ? name : ''
}

function argsRawOf(block: any): string {
  const raw = block?.call?.argsRaw ?? block?.argsRaw
  return typeof raw === 'string' ? raw : ''
}

/**
 * 动作回执工具的调用卡：默认只占一行（方法名 + 关键结果），
 * 参数与完整结果收进原生 `<details>`，需要时再展开。
 */
export function ReceiptToolView({ t, phase, block, toolName }: {
  t: TextFn
  phase?: string
  block?: any
  toolName?: string
}) {
  const name = toolNameOf(toolName, block)
  if (phase !== 'result') {
    return h('div', { className: 'dsh-readpilot-tool-card' },
      h('div', { className: 'dsh-readpilot-tool-card-pending' }, `${name} · ${t('loading')}`))
  }
  const text = readerToolResultText(block)
  if (!text) return null
  return h('details', { className: 'dsh-readpilot-tool-receipt' },
    h('summary', null,
      h('span', { className: 'dsh-readpilot-tool-receipt-name' }, name),
      h('span', { className: 'dsh-readpilot-tool-receipt-result' }, receiptKeyResult(text))),
    h('pre', { className: 'dsh-readpilot-tool-card-raw' }, receiptDetail(argsRawOf(block), text)))
}
