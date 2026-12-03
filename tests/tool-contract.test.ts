import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/host/app.ts'
import { registerTools } from '../src/host/register-tools.ts'
import { isReaderTool } from '../src/host/modules/tools/contracts.ts'
import { fakeContext, makeLibrary } from './support/api-helpers.ts'

const MIGRATED = new Set([
  'reader_context',
  'reader_digest',
  'reader_goto',
  'reader_mark',
  'reader_note',
  'reader_open',
  'reader_open_panel',
  'reader_read',
  'reader_search',
])

const LEGACY = new Set([
  'reader_books',
  'reader_memory',
  'reader_notes',
  'reader_status',
  'reader_tag',
])

test('every_agent_tool_uses_defineReaderTool_or_is_known_legacy', async t => {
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
    if (MIGRATED.has(name)) {
      assert.equal(isReaderTool(tool), true, `${name} must use defineReaderTool`)
      continue
    }
    assert.equal(LEGACY.has(name), true, `new tool ${name} must use defineReaderTool`)
  }

  const migrated = [...registered.entries()]
    .filter(([, tool]) => isReaderTool(tool))
    .map(([name]) => name)
    .sort()
  assert.deepEqual(migrated, [...MIGRATED].sort())
})
