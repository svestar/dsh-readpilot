import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { enErrors, zhErrors } from '../src/client/locale/errors.ts'
import { NoteFileError } from '../src/host/modules/notes/files/paths.ts'
import { PluginError, ReaderError, errorCode, errorRetryable } from '../src/host/lib/errors.ts'
import { readJson, writeJson } from '../src/host/lib/fs-json.ts'
import { createReadingMediaRoutes } from '../src/host/modules/reading/media.ts'
import { createPdfPageRenderer } from '../src/host/modules/reading/visual/pdf.ts'
import { limitText } from '../src/host/lib/limit.ts'
import { enqueueWrite, waitForWrites } from '../src/host/lib/write-queue.ts'

test('lib_limit_text_trims_and_caps', () => {
  assert.equal(limitText('  hello  ', 10), 'hello')
  assert.equal(limitText('abcdef', 3), 'abc')
  assert.equal(limitText(null, 3), '')
  assert.equal(limitText('x', -1), '')
})

test('lib_fs_json_round_trips_and_falls_back', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-plugin-test-'))
  try {
    const path = join(dir, 'nested', 'state.json')
    assert.deepEqual(await readJson(path, { fallback: true }), { fallback: true })

    await writeJson(path, { count: 2 })
    assert.deepEqual(await readJson(path, {}), { count: 2 })

    writeFileSync(path, '{not json')
    assert.deepEqual(await readJson(path, { fallback: true }), { fallback: true })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('lib_fs_json_concurrent_writes_do_not_conflict', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-plugin-test-'))
  try {
    const path = join(dir, 'nested', 'state.json')
    const values = Array.from({ length: 20 }, (_, index) => ({ index }))
    await Promise.all(values.map(value => writeJson(path, value)))
    const loaded = await readJson<unknown>(path, null)
    assert.ok(values.some(value => JSON.stringify(value) === JSON.stringify(loaded)), '结果应是某次写入的合法对象')
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 })
  }
})

test('lib_write_queue_serializes_and_survives_failure', async () => {
  const order: string[] = []
  const first = enqueueWrite('lib-test', async () => {
    await new Promise(resolve => setTimeout(resolve, 10))
    order.push('first')
  })
  const failing = enqueueWrite('lib-test', async () => {
    order.push('failing')
    throw new Error('boom')
  })
  const failingCheck = assert.rejects(failing, /boom/)
  const last = enqueueWrite('lib-test', async () => {
    order.push('last')
  })

  await first
  await failingCheck
  await last
  await waitForWrites()
  assert.deepEqual(order, ['first', 'failing', 'last'])
})

test('lib_plugin_error_keeps_its_code', () => {
  assert.equal(errorCode(new PluginError('unknown-endpoint', 'x'), 'fallback'), 'unknown-endpoint')
  assert.equal(errorCode(new Error('x'), 'fallback'), 'fallback')
  assert.equal(errorCode({ code: '' }, 'fallback'), 'fallback')
})

test('lib_error_retryable_defaults_and_overrides', () => {
  assert.equal(errorRetryable(new PluginError('unknown-endpoint', 'x')), false)
  assert.equal(errorRetryable(new PluginError('workspace-unavailable', 'x', true)), true)
  assert.equal(errorRetryable(new Error('x')), false)
})

test('lib_note_file_error_is_a_plugin_error', () => {
  const error = new NoteFileError('note-not-found', '笔记不存在')
  assert.ok(error instanceof PluginError)
  assert.equal(error.name, 'NoteFileError')
  assert.equal(errorCode(error, 'fallback'), 'note-not-found')
  assert.equal(errorRetryable(error), false)
})

test('lib_domain_error_codes_have_localized_entries', () => {
  const codes = [
    'invalid-pdf',
    'pdf-too-many-pages',
    'corrupt-pdf',
    'encrypted-pdf',
    'epub-version-busy',
    'invalid-epub',
    'invalid-text',
    'invalid-book',
    'invalid-note',
    'note-not-found',
    'note-exists',
    'note-conflict',
    'note-too-large',
    'invalid-history',
    'history-not-found',
  ]
  for (const code of codes) {
    const key = `error.${code}`
    assert.ok(key in zhErrors, `缺少中文映射：${key}`)
    assert.ok(key in enErrors, `缺少英文映射：${key}`)
  }
  assert.match(zhErrors['error.encrypted-pdf'], /加密/)
  assert.match(zhErrors['error.corrupt-pdf'], /损坏/)
  assert.match(zhErrors['error.pdf-too-many-pages'], /2000/)
  assert.match(zhErrors['error.epub-version-busy'], /稍后重试/)
  assert.match(enErrors['error.encrypted-pdf'], /encrypted/i)
  assert.match(enErrors['error.corrupt-pdf'], /corrupt/i)
  assert.match(enErrors['error.pdf-too-many-pages'], /2000/)
  assert.match(enErrors['error.epub-version-busy'], /try again/i)
})

test('lib_plugin_error_preserves_cause', () => {
  const cause = new Error('inner failure')
  const reader = new ReaderError('corrupt-pdf', '坏文件', false, { cause })
  assert.equal(reader.cause, cause)
  const plugin = new PluginError('plugin-error', '失败', true, { cause })
  assert.equal(plugin.cause, cause)
  assert.equal(errorCode(plugin, 'fallback'), 'plugin-error')
})

test('rpc_route_and_media_preserve_pdf_validation_error_code', async () => {
  const renderer = createPdfPageRenderer({ cacheDir: 'test-cache' })
  let failure: unknown
  try {
    await renderer.render({ bookId: 'book-1', filePath: 'missing.pdf', page: 1, scale: 4 })
  } catch (error) {
    failure = error
  }
  assert.ok(failure instanceof ReaderError)
  assert.equal(failure.code, 'invalid-pdf')

  const routes = createReadingMediaRoutes({} as any)
  const route = routes.find(item => item.path === '/api/dsh-readpilot/pdf-page')!
  const mapped = route.errorResponse!(failure)
  assert.equal(mapped.status, 400)
  assert.equal(mapped.contentType, 'application/json; charset=utf-8')
  const body = JSON.parse(String(mapped.body))
  assert.equal(body.error.code, 'invalid-pdf')
  assert.match(body.error.message, /scale/)

  const tooMany = route.errorResponse!(new ReaderError('pdf-too-many-pages', 'PDF 页数超过 2000 页上限（共 2001 页）'))
  assert.equal(tooMany.status, 400)
  const tooManyBody = JSON.parse(String(tooMany.body))
  assert.equal(tooManyBody.error.code, 'pdf-too-many-pages')
  assert.match(tooManyBody.error.message, /2001/)
})

test('lib_fs_json_cleans_up_temp_file_after_failed_rename', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-plugin-test-'))
  try {
    const path = join(dir, 'state.json')
    mkdirSync(path)
    await assert.rejects(() => writeJson(path, { count: 1 }))
    assert.deepEqual(readdirSync(dir).filter(name => name.endsWith('.tmp')), [])

    rmSync(path, { recursive: true, force: true })
    await writeJson(path, { count: 2 })
    assert.deepEqual(readdirSync(dir), ['state.json'])
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 })
  }
})
