import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.ts'
import { registerHttp } from '../src/host/http.ts'
import { createFakeHost } from './support/fake-host.ts'
import { fakeContext } from './support/api-helpers.ts'

/**
 * Boot the Host half against a temporary `DSH_HOME` and speak to it over real
 * `Request` objects. This is the cheapest check that the registered route, its
 * envelope, and its error mapping actually work — `typecheck` cannot see any of
 * that, and the UI only notices after the plugin is installed.
 */
test('rpc_route_answers_endpoints_and_rejects_unknown', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-readpilot-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const host = createFakeHost()
  try {
    apply(host.ctx)

    assert.equal(host.routes.length, 7)
    const route = host.routes[0]
    assert.equal(route.path, '/api/dsh-readpilot')
    assert.deepEqual(route.methods, ['POST'])
    assert.equal(route.requestBody, 'buffered')
    assert.equal(host.tools.length, 17)

    const state = await host.call('state')
    assert.equal(state.status, 200)
    assert.equal(state.body.ok, true)
    assert.equal(state.body.value.settings.libraryDir, null)
    assert.deepEqual(state.body.value.books, [])

    const unknown = await host.call('nope')
    assert.equal(unknown.status, 400)
    assert.equal(unknown.body.ok, false)
    assert.equal(unknown.body.error.code, 'unknown-endpoint')
    assert.equal(unknown.body.error.retryable, false)

    const invalid = await host.call(null)
    assert.equal(invalid.body.ok, false)
    assert.equal(invalid.body.error.code, 'bad-request')
    assert.equal(invalid.body.error.retryable, false)
  } finally {
    host.dispose()
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    rmSync(home, { recursive: true, force: true })
  }
})

test('first_turn_promotes_a_provisional_book_session', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-readpilot-'))
  const library = mkdtempSync(join(tmpdir(), 'dsh-readpilot-library-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    mkdirSync(library, { recursive: true })
    writeFileSync(join(library, 'demo.txt'), '第一章 开始\n\n正文内容。', 'utf8')
    const ctx = fakeContext()
    const host = createFakeHost({
      services: {
        workspaceRegistry: ctx.get('workspaceRegistry'),
        sessionQuery: { readSession: async () => ({ events: [] }) },
      },
    })
    try {
      apply(host.ctx)
      const configured = await host.call('configure', { path: library })
      assert.equal(configured.body.ok, true)
      const bookId = configured.body.value.books[0].id
      const bound = await host.call('session', { bookId, sessionId: 's1', provisional: true })
      assert.equal(bound.body.ok, true)
      const before = await host.call('companionSessions', { bookId })
      assert.equal(before.body.value.currentSessionId, null)

      host.emit('session/event', { id: 's1' }, { type: 'turn/start' })
      let currentSessionId: string | null = null
      for (let attempt = 0; attempt < 20 && currentSessionId !== 's1'; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 5))
        const after = await host.call('companionSessions', { bookId })
        currentSessionId = after.body.value.currentSessionId
      }
      assert.equal(currentSessionId, 's1')
    } finally {
      host.dispose()
    }
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    rmSync(home, { recursive: true, force: true })
    rmSync(library, { recursive: true, force: true })
  }
})

test('rpc_route_reports_retryable_errors', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-readpilot-'))
  const library = mkdtempSync(join(tmpdir(), 'dsh-readpilot-library-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const host = createFakeHost()
  try {
    apply(host.ctx)
    const response = await host.call('configure', { path: library })
    assert.equal(response.status, 400)
    assert.equal(response.body.ok, false)
    assert.equal(response.body.error.code, 'workspace-unavailable')
    assert.equal(response.body.error.retryable, true)
  } finally {
    host.dispose()
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    rmSync(home, { recursive: true, force: true })
    rmSync(library, { recursive: true, force: true })
  }
})

test('media_route_serves_the_plugin_icon_with_cache_headers', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-readpilot-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const host = createFakeHost()
  try {
    apply(host.ctx)
    const route = host.routes.find(item => item.path === '/api/dsh-readpilot/icon')
    assert.ok(route)
    assert.deepEqual(route.methods, ['GET'])

    const response = await host.request('/api/dsh-readpilot/icon')
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'image/svg+xml')
    assert.match(response.headers.get('cache-control') ?? '', /immutable/)
    assert.match(await response.text(), /<svg/)
  } finally {
    host.dispose()
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    rmSync(home, { recursive: true, force: true })
  }
})

test('media_route_escapes_html_in_epub_document_errors', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-readpilot-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const host = createFakeHost()
  try {
    apply(host.ctx)
    const route = host.routes.find(item => item.path === '/api/dsh-readpilot/epub-doc')
    assert.ok(route)
    const bookId = encodeURIComponent('<img src=x onerror=alert(1)>')
    const response = await route.fetch(new Request(
      `http://127.0.0.1/api/dsh-readpilot/epub-doc?bookId=${bookId}&href=x`,
    ))
    assert.equal(response.status, 400)
    const body = await response.text()
    assert.ok(body.includes('&lt;img src=x onerror=alert(1)&gt;'))
    assert.equal(body.includes('<img src=x onerror=alert(1)>'), false)
  } finally {
    host.dispose()
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    rmSync(home, { recursive: true, force: true })
  }
})

test('rpc_route_rejects_a_malformed_body', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-readpilot-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const host = createFakeHost()
  try {
    apply(host.ctx)
    const response = await host.request('/api/dsh-readpilot', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not json',
    })
    assert.equal(response.status, 400)
    assert.equal(((await response.json()) as any).error.code, 'bad-request')
  } finally {
    host.dispose()
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    rmSync(home, { recursive: true, force: true })
  }
})

test('http_cleanup_awaits_route_disposers', async () => {
  const events: string[] = []
  let cleanup: (() => Promise<void>) | undefined
  const scope = {
    effect(callback: () => unknown) {
      cleanup = callback() as () => Promise<void>
      return () => {}
    },
    connection: {
      fetch: {
        register() {
          events.push('register')
          return async () => {
            await new Promise(resolve => setTimeout(resolve, 0))
            events.push('dispose')
          }
        },
      },
    },
  }
  registerHttp({
    inject(_names: string[], callback: (value: any) => unknown) {
      callback(scope)
    },
  }, { mediaRoutes: [] } as any, [])
  assert.ok(cleanup)
  const pending = cleanup()
  assert.ok(pending instanceof Promise)
  events.push('after-call')
  await pending
  assert.deepEqual(events, ['register', 'after-call', 'dispose'])
})
