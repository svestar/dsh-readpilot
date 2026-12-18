import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.ts'
import { registerHttp } from '../src/host/http.ts'
import { ReaderError } from '../src/host/lib/errors.ts'
import { decodeText } from '../src/host/modules/reading/formats.ts'
import { parseEpub } from '../src/host/modules/reading/formats/epub/index.ts'
import { parsePdf } from '../src/host/modules/reading/formats/pdf/index.ts'
import { NoteFileError } from '../src/host/modules/notes/files/paths.ts'
import { createNotesStore } from '../src/host/modules/notes/store.ts'
import { createReadingMediaRoutes } from '../src/host/modules/reading/media.ts'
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

function rpcRouteFor(handle: (endpoint: string, payload: unknown) => Promise<unknown>) {
  let route: any
  const scope = {
    effect(callback: () => unknown) {
      callback()
      return () => {}
    },
    connection: {
      fetch: {
        register(entry: any) {
          route = entry
          return async () => {}
        },
      },
    },
  }
  registerHttp({
    inject(_names: string[], callback: (value: any) => unknown) {
      callback(scope)
    },
  }, { router: { handle }, mediaRoutes: [] } as any)
  assert.ok(route)
  return async (endpoint: string) => {
    const response = await route.fetch(new Request('http://127.0.0.1/api/dsh-readpilot', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint, payload: null }),
    }))
    return { status: response.status, body: await response.json() as any }
  }
}

test('rpc_route_preserves_business_error_code_and_retryable', async () => {
  const call = rpcRouteFor(async () => {
    throw new ReaderError('no-extractable-text', '这本书没有可提取的文本')
  })
  const response = await call('open')
  assert.equal(response.status, 400)
  assert.equal(response.body.ok, false)
  assert.equal(response.body.error.code, 'no-extractable-text')
  assert.equal(response.body.error.message, '这本书没有可提取的文本')
  assert.equal(response.body.error.retryable, false)
})

test('rpc_route_preserves_reading_format_validation_errors', async () => {
  const invalidText = rpcRouteFor(async () => decodeText(Buffer.from([0x81, 0x30])))
  const text = await invalidText('open')
  assert.equal(text.status, 400)
  assert.equal(text.body.error.code, 'invalid-text')
  assert.match(text.body.error.message, /无法识别文本编码/)

  const invalidEpub = rpcRouteFor(async () => parseEpub(Buffer.from('not a zip'), 'broken.epub'))
  const epub = await invalidEpub('open')
  assert.equal(epub.status, 400)
  assert.equal(epub.body.error.code, 'invalid-epub')
  assert.match(epub.body.error.message, /EPUB/)
  const pdf = await rpcRouteFor(async () => parsePdf(Buffer.from('%PDF-1.4\nnot a valid pdf'), 'broken.pdf'))('open')
  assert.equal(pdf.status, 400)
  assert.equal(pdf.body.error.code, 'corrupt-pdf')
  assert.match(pdf.body.error.message, /损坏/)
})

test('rpc_route_reports_internal_failures_without_leaking_details', async () => {
  const call = rpcRouteFor(async () => {
    throw Object.assign(new Error('ENOENT: no such file or directory, open C:\\secret\\book.txt'), { code: 'ENOENT' })
  })
  const response = await call('open')
  assert.equal(response.status, 500)
  assert.equal(response.body.ok, false)
  assert.equal(response.body.error.code, 'plugin-error')
  assert.equal(response.body.error.retryable, false)
  assert.ok(typeof response.body.error.message === 'string' && response.body.error.message.length > 0)
  assert.doesNotMatch(response.body.error.message, /ENOENT|secret|book\.txt/i)
})

test('media_route_internal_errors_do_not_leak_details', () => {
  const routes = createReadingMediaRoutes({} as any)
  const doc = routes.find(route => route.path === '/api/dsh-readpilot/epub-doc')!
  const docFailure = doc.errorResponse!(new Error('ENOENT: open C:\\secret\\book.epub'))
  assert.equal(docFailure.status, 500)
  assert.doesNotMatch(String(docFailure.body), /ENOENT|secret|book\.epub/i)

  const asset = routes.find(route => route.path === '/api/dsh-readpilot/book-asset')!
  const assetFailure = asset.errorResponse!(new Error('EACCES C:\\secret\\file.png'))
  assert.equal(assetFailure.status, 500)
  assert.doesNotMatch(String(assetFailure.body), /EACCES|secret|file\.png/i)

  const business = asset.errorResponse!(new ReaderError('invalid-path', '路径无效'))
  assert.equal(business.status, 400)
  assert.match(String(business.body), /invalid-path/)
})

test('rpc_route_preserves_note_business_error_codes', async () => {
  const notFound = rpcRouteFor(async () => {
    throw new NoteFileError('note-not-found', '笔记不存在')
  })
  const response = await notFound('note-file')
  assert.equal(response.status, 400)
  assert.equal(response.body.ok, false)
  assert.equal(response.body.error.code, 'note-not-found')
  assert.equal(response.body.error.message, '笔记不存在')

  const dataDir = mkdtempSync(join(tmpdir(), 'dsh-readpilot-'))
  try {
    const store = createNotesStore(dataDir)
    const invalid = rpcRouteFor(async () => {
      await store.add('book-a', {
        chapterId: 'c1', blockIndex: 0, offset: 0, color: 'orange', quote: 'q', note: '',
      })
    })
    const invalidResponse = await invalid('notes')
    assert.equal(invalidResponse.status, 400)
    assert.equal(invalidResponse.body.error.code, 'invalid-note')
    assert.match(invalidResponse.body.error.message, /unknown highlight color/)

    const invalidBook = rpcRouteFor(async () => {
      await store.list('../escape')
    })
    const invalidBookResponse = await invalidBook('notes')
    assert.equal(invalidBookResponse.status, 400)
    assert.equal(invalidBookResponse.body.error.code, 'invalid-book')
    assert.match(invalidBookResponse.body.error.message, /bookId/)
  } finally {
    rmSync(dataDir, { recursive: true, force: true })
  }
})

test('media_route_cover_maps_missing_and_internal_errors_through_http', async () => {
  function routesFor(service: any) {
    const routes: any[] = []
    const scope = {
      effect(callback: () => unknown) {
        callback()
        return () => {}
      },
      connection: {
        fetch: {
          register(entry: any) {
            routes.push(entry)
            return async () => {}
          },
        },
      },
    }
    registerHttp({
      inject(_names: string[], callback: (value: any) => unknown) {
        callback(scope)
      },
    }, { router: { handle: async () => null }, mediaRoutes: createReadingMediaRoutes(service) } as any)
    return routes
  }

  const missing = routesFor({ cover: async () => { throw new ReaderError('no-cover', '这本书没有封面') } })
    .find(route => route.path === '/api/dsh-readpilot/cover')!
  const missingResponse = await missing.fetch(new Request('http://127.0.0.1/api/dsh-readpilot/cover?bookId=x'))
  assert.equal(missingResponse.status, 404)
  assert.equal(await missingResponse.text(), '')
  assert.equal(missingResponse.headers.get('cache-control'), 'no-store')

  const internal = routesFor({ cover: async () => { throw new Error('EACCES: open C:\\secret\\cover.png') } })
    .find(route => route.path === '/api/dsh-readpilot/cover')!
  const internalResponse = await internal.fetch(new Request('http://127.0.0.1/api/dsh-readpilot/cover?bookId=x'))
  assert.equal(internalResponse.status, 500)
  const body = await internalResponse.json() as any
  assert.equal(body.ok, false)
  assert.equal(body.error.code, 'media-error')
  assert.doesNotMatch(body.error.message, /EACCES|secret|cover\.png/i)
})
