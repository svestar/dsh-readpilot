import test from 'node:test'
import assert from 'node:assert/strict'
import { RECEIPT_TOOL_NAMES, ReceiptToolView, receiptDetail, receiptKeyResult } from '../src/client/modules/toolview/ReceiptToolView.ts'
import { bindFakeRuntime, collectText, findAll } from './support/vdom.ts'

const t = (key: string) => key

function render(props: any) {
  bindFakeRuntime()
  return ReceiptToolView({ t, ...props })
}

const selectResult = JSON.stringify({
  state: 'queued',
  actionId: 'a1',
  queued: true,
  blockIndex: 12,
  blockOffset: 40,
  locator: 'b1:c1:320',
  message: '选中已排队，阅读器会在 1 秒内响应。',
})

test('receipt_tool_view_collapses_args_into_one_summary_line', () => {
  const view = render({
    toolName: 'reader_select',
    phase: 'result',
    block: {
      call: { name: 'reader_select', argsRaw: JSON.stringify({ book: 'b1', chapter: 'c1', quote: '片段' }) },
      content: [{ type: 'text', text: selectResult }],
    },
  })
  const details = findAll(view, node => node.type === 'details')[0]
  assert.equal(details.props.className, 'dsh-readpilot-tool-receipt')
  const summary = findAll(details, node => node.type === 'summary')[0]
  assert.match(collectText(summary), /reader_select/)
  assert.match(collectText(summary), /选中已排队/)
  assert.equal(findAll(summary, node => node.type === 'pre').length, 0)
  const raw = findAll(details, node => node.type === 'pre')[0]
  assert.match(collectText(raw), /"args"/)
  assert.match(collectText(raw), /"result"/)
})

test('receipt_tool_view_keeps_pending_calls_on_one_line', () => {
  const view = render({ toolName: 'reader_goto', phase: 'start', block: { name: 'reader_goto', argsRaw: '{}' } })
  assert.equal(findAll(view, node => node.type === 'details').length, 0)
  assert.match(collectText(view), /reader_goto/)
  assert.match(collectText(view), /loading/)
})

test('receipt_tool_view_falls_back_to_the_call_name_and_skips_foreign_results', () => {
  const named = render({
    phase: 'result',
    block: { call: { name: 'reader_mark', argsRaw: '' }, content: [{ type: 'text', text: '{"state":"succeeded"}' }] },
  })
  assert.match(collectText(findAll(named, node => node.type === 'summary')[0]), /reader_mark/)
  assert.equal(render({ toolName: 'reader_mark', phase: 'result', block: { content: [{ type: 'image' }] } }), null)
})

test('receipt_key_result_prefers_the_receipt_message', () => {
  assert.equal(receiptKeyResult(selectResult), '选中已排队，阅读器会在 1 秒内响应。')
  assert.equal(receiptKeyResult('{"state":"queued","message":""}'), 'queued')
  assert.equal(receiptKeyResult('{"actionId":"a1"}'), '')
  assert.equal(receiptKeyResult('not json'), '')
  assert.equal(receiptKeyResult('[1,2]'), '')
})

test('receipt_detail_keeps_args_and_result_and_truncates', () => {
  assert.deepEqual(JSON.parse(receiptDetail('{"book":"b1"}', '{"state":"queued"}')), {
    args: { book: 'b1' },
    result: { state: 'queued' },
  })
  assert.deepEqual(JSON.parse(receiptDetail('', 'not json')), { result: 'not json' })
  assert.equal(receiptDetail('', `{"text":"${'x'.repeat(5000)}"}`).length, 4000)
})

test('receipt_tool_names_cover_every_action_tool', () => {
  assert.deepEqual([...RECEIPT_TOOL_NAMES].sort(), [
    'reader_action',
    'reader_bookmark',
    'reader_goto',
    'reader_mark',
    'reader_note',
    'reader_open_panel',
    'reader_select',
  ])
})
