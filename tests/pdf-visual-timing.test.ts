import test from 'node:test'
import assert from 'node:assert/strict'
import { bindSearchRuntime } from './support/search-runtime.ts'
import { READER_PALETTES } from '../src/client/lib/preferences.ts'
import { useVisual } from '../src/client/modules/reader/use-visual.ts'
import type { CallRpc, Screen } from '../src/client/lib/types.ts'

const translate = (key: string) => key
const setSelection = () => {}
const selectChapter = async () => true
const SIZE = { width: 500, height: 700, pageCount: 3 }
const TEXT_ITEMS = [{ text: 'hello', left: 0, top: 0, width: 10, height: 10, fontSize: 10 }]
const screen = {
  kind: 'book',
  detail: { book: { id: 'b1', mtimeMs: 1000, format: 'pdf' }, toc: [{ id: 'c1', title: 'One', page: 1 }] },
  content: { chapterId: 'c1', title: 'One', blocks: [] },
} as unknown as Screen

function options(call: CallRpc) {
  return {
    call,
    t: translate,
    screen,
    palette: READER_PALETTES.auto,
    setSelection,
    selectChapter,
    readingMode: 'paged' as const,
    layout: 'single' as const,
  }
}

async function settle(): Promise<void> {
  for (let index = 0; index < 8; index += 1) await new Promise(resolve => setTimeout(resolve, 0))
}

test('pdf_size_request_precedes_text_items', async () => {
  const calls: Array<Record<string, unknown>> = []
  let releaseText = () => {}
  const gate = new Promise<void>(resolve => { releaseText = resolve })
  const call = (async (endpoint: string, payload: any) => {
    calls.push({ endpoint, ...payload })
    if (payload.textItems === false) return { ...SIZE, textItems: [] }
    await gate
    return { ...SIZE, textItems: TEXT_ITEMS }
  }) as unknown as CallRpc
  const runtime = bindSearchRuntime()
  const opened = runtime.render(() => useVisual(options(call)))
  opened.setVisual({ kind: 'pdf', page: 1, scale: 1.5 })
  runtime.render(() => useVisual(options(call)))
  await settle()
  let view = runtime.render(() => useVisual(options(call)))

  assert.deepEqual(calls, [
    { endpoint: 'pageView', bookId: 'b1', page: 1, scale: 1, textItems: false },
    { endpoint: 'pageView', bookId: 'b1', page: 1, scale: 1.5 },
  ])
  assert.deepEqual(view.loadedView, { bookId: 'b1', page: 1 })
  assert.deepEqual(view.pageViews, [{ width: 750, height: 1050, pageCount: 3, textItems: [] }])
  assert.equal(view.visualLoading, false)
  assert.equal(view.visualError, '')

  releaseText()
  await settle()
  view = runtime.render(() => useVisual(options(call)))
  assert.deepEqual(view.pageViews[0].textItems, TEXT_ITEMS)
  assert.equal(view.pageViews[0].width, 750)
  assert.equal(view.visualError, '')
})
