import test from 'node:test'
import assert from 'node:assert/strict'
import { RPC_TIMING_KEY, createRpc, readRpcTimings } from '../src/client/lib/rpc.ts'

/**
 * 耗时日志只包在调用器外面，所以这里用假 `fetch` 与假 `localStorage` 就够：
 * 不需要 DOM，也不需要跑起来的 DSH。
 */
const globalAny = globalThis as any
const realConsole = globalAny.console
const realFetch = globalAny.fetch

function stubWindow(enabled: boolean): void {
  globalAny.window = {
    localStorage: {
      getItem: (key: string) => (key === RPC_TIMING_KEY && enabled ? '1' : null),
    },
  }
}

function stubFetch(handler: () => Response): void {
  globalAny.fetch = (async () => handler()) as typeof fetch
}

function stubConsole(): string[] {
  const lines: string[] = []
  globalAny.console = { ...realConsole, info: (line: string) => { lines.push(line) } }
  return lines
}

function restore(): void {
  delete globalAny.window
  globalAny.fetch = realFetch
  globalAny.console = realConsole
}

test('rpc_timing_is_off_without_the_switch', async () => {
  const lines = stubConsole()
  stubFetch(() => new Response(JSON.stringify({ ok: true, value: 1 }), { status: 200 }))
  try {
    const call = createRpc('/api/dsh-readpilot')
    assert.equal(await call('state'), 1)
    assert.deepEqual(readRpcTimings(), [])
    assert.deepEqual(lines, [])
  } finally {
    restore()
  }
})

test('rpc_timing_records_method_and_duration_when_enabled', async () => {
  const lines = stubConsole()
  stubWindow(true)
  stubFetch(() => new Response(JSON.stringify({ ok: true, value: { count: 3 } }), { status: 200 }))
  try {
    const call = createRpc('/api/dsh-readpilot')
    assert.deepEqual(await call('notes.list', { bookId: 'b1' }), { count: 3 })
    const recorded = readRpcTimings()
    assert.equal(recorded.length, 1)
    assert.equal(recorded[0].method, 'notes.list')
    assert.equal(recorded[0].ok, true)
    assert.ok(Number.isFinite(recorded[0].ms) && recorded[0].ms >= 0)
    assert.match(lines[0], /notes\.list/)
    assert.match(lines[0], /ok/)
    assert.equal(typeof globalAny.window.dshReadpilotRpcTimings, 'function')
    assert.deepEqual(globalAny.window.dshReadpilotRpcTimings(), recorded)
  } finally {
    restore()
  }
})

test('rpc_timing_records_failed_calls', async () => {
  stubConsole()
  stubWindow(true)
  stubFetch(() => new Response(
    JSON.stringify({ ok: false, error: { code: 'unknown-endpoint', message: '没有这个接口' } }),
    { status: 400 },
  ))
  try {
    const call = createRpc('/api/dsh-readpilot')
    const before = readRpcTimings().length
    await assert.rejects(call('bad'), (error: any) => error.code === 'unknown-endpoint')
    const recorded = readRpcTimings()
    assert.equal(recorded.length, before + 1)
    const last = recorded[recorded.length - 1]
    assert.equal(last.method, 'bad')
    assert.equal(last.ok, false)
  } finally {
    restore()
  }
})

test('rpc_timing_keeps_only_the_latest_records', async () => {
  stubConsole()
  stubWindow(true)
  stubFetch(() => new Response(JSON.stringify({ ok: true, value: null }), { status: 200 }))
  try {
    const call = createRpc('/api/dsh-readpilot')
    for (let index = 0; index < 60; index += 1) await call(`state.${index}`)
    const recorded = readRpcTimings()
    assert.equal(recorded.length, 50)
    assert.equal(recorded[0].method, 'state.10')
    assert.equal(recorded[49].method, 'state.59')
  } finally {
    restore()
  }
})
