import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/host/app.ts'
import { registerTools } from '../src/host/register-tools.ts'
import { isReaderTool } from '../src/host/modules/tools/contracts.ts'
import { defineReaderTool } from '../src/host/modules/tools/define.ts'
import { OUTPUT_SCHEMA } from '../src/host/modules/tools/shared.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

const MIGRATED = new Set([
  'reader_action',
  'reader_bookmark',
  'reader_books',
  'reader_context',
  'reader_digest',
  'reader_goto',
  'reader_mark',
  'reader_memory',
  'reader_note',
  'reader_notes',
  'reader_open',
  'reader_open_panel',
  'reader_read',
  'reader_search',
  'reader_select',
  'reader_status',
  'reader_tag',
])

async function setupTools(t: any, files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-tool-contract-'))
  const library = join(root, 'books')
  const data = join(root, 'data')
  await mkdir(library, { recursive: true })
  for (const [name, text] of Object.entries(files)) await writeFile(join(library, name), text, 'utf8')
  t.after(() => rm(root, { recursive: true, force: true }))
  const registered = new Map<string, any>()
  const ctx = {
    ...fakeContext(),
    tools: {
      register(definition: any) {
        registered.set(definition.name, definition)
        return () => registered.delete(definition.name)
      },
    },
  }
  const app = createApp({ ctx, dataDir: data })
  const state = await app.api.configureLibrary({ path: library })
  const dispose = registerTools(ctx, app.modules)
  t.after(dispose)
  return { app, state, registered }
}

test('every_agent_tool_uses_define_reader_tool', async t => {
  const { library, data } = await makeLibrary(t)
  const registered = new Map<string, any>()
  const ctx = {
    ...fakeContext(),
    tools: {
      register(definition: any) {
        registered.set(definition.name, definition)
        return () => registered.delete(definition.name)
      },
    },
  }
  const app = createApp({ ctx, dataDir: data })
  await app.api.configureLibrary({ path: library })
  const dispose = registerTools(ctx, app.modules)
  t.after(dispose)

  for (const [name, tool] of registered) {
    assert.equal(MIGRATED.has(name), true, `new tool ${name} must use defineReaderTool`)
    assert.equal(isReaderTool(tool), true, `${name} must use defineReaderTool`)
    assert.equal(tool.parameters.type, 'object', `${name} must declare an input object schema`)
    assert.equal(typeof tool.output.schema, 'object', `${name} must declare an output schema`)
  }

  const migrated = [...registered.entries()]
    .filter(([, tool]) => isReaderTool(tool))
    .map(([name]) => name)
    .sort()
  assert.deepEqual(migrated, [...MIGRATED].sort())
})

test('reader_tool_rejects_invalid_arguments_before_execute', async () => {
  let calls = 0
  const tool = defineReaderTool({
    name: 'reader_probe',
    description: 'probe',
    parameters: { action: { type: 'string', required: true, enum: ['a', 'b'] } },
    outputSchema: OUTPUT_SCHEMA,
    async execute() {
      calls += 1
      return {}
    },
  })
  await assert.rejects(() => tool.execute({ action: 'c' }, {} as any), /invalid arguments/)
  assert.equal(calls, 0)
})

test('reader_tools_resolve_chapters_beyond_open_toc_limit', async t => {
  const chapters = Array.from({ length: 205 }, (_, index) => {
    const number = index + 1
    return `第 ${number} 章 标题${number}\n\n正文${number}。`
  })
  const { registered, state } = await setupTools(t, { 'many.txt': chapters.join('\n\n') })
  const book = state.books[0].title

  const opened = await registered.get('reader_open')!.execute({ book })
  assert.equal(opened.toc.length, 200)
  assert.equal(opened.tocTotal, 205)
  assert.equal(opened.tocTruncated, true)

  const goto = await registered.get('reader_goto')!.execute({ book, chapter: '第 205 章 标题205' })
  assert.equal(goto.chapterId, 'c205')
  assert.equal(goto.chapterTitle, '第 205 章 标题205')
  assert.equal(goto.queued, true)

  const selected = await registered.get('reader_select')!.execute({ book, chapter: 'c205', quote: '正文205。' })
  assert.equal(selected.chapterId, 'c205')
  assert.equal(selected.chapterTitle, '第 205 章 标题205')
  assert.equal(selected.queued, true)
})

test('reader_context_toc_truncated_compares_returned_window', async t => {
  const text = [1, 2, 3, 4].map(number => `第 ${number} 章 标题${number}\n\n正文${number}。`).join('\n\n')
  const { app, state } = await setupTools(t, { 'four.txt': text })
  const bookId = state.books[0].id

  await app.api.saveReadingProgress({ bookId, chapterId: 'c004', percent: 50 })
  const tail = await app.api.toolContext({ book: 'four' })
  assert.equal(tail.tocTotal, 4)
  assert.deepEqual(tail.toc.map((item: any) => item.id), ['c002', 'c003', 'c004'])
  assert.equal(tail.tocTruncated, true)

  await app.api.saveReadingProgress({ bookId, chapterId: 'c001', percent: 10 })
  const head = await app.api.toolContext({ book: 'four' })
  assert.equal(head.tocTotal, 4)
  assert.equal(head.toc.length, 4)
  assert.equal(head.tocTruncated, false)
})

test('reader_tool_descriptions_state_the_toc_cap', async t => {
  const { registered } = await setupTools(t, { 'one.txt': '第一章 开始\n\n正文。' })
  const opened = String(registered.get('reader_open')!.description)
  const context = String(registered.get('reader_context')!.description)
  assert.match(opened, /200/)
  assert.match(opened, /tocTotal/)
  assert.match(opened, /tocTruncated/)
  assert.doesNotMatch(context, /full table of contents/i)
  assert.match(context, /200/)
  assert.match(context, /tocTruncated/)
  assert.match(context, /reader_digest/)
  assert.match(context, /reader_search/)
})
