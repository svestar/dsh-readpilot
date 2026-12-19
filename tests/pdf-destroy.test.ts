import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPdfPageRenderer } from '../src/host/modules/reading/visual/pdf.ts'
import { parsePdf } from '../src/host/modules/reading/formats/pdf/index.ts'
import { ReaderError } from '../src/host/lib/errors.ts'
import { makePdf } from './support/api-helpers.ts'

function fakePdfDocument() {
  const page = {
    getViewport({ scale }: { scale: number }) {
      return { width: 20 * scale, height: 20 * scale, scale, convertToViewportPoint: () => [0, 0] }
    },
    render() { return { promise: Promise.resolve() } },
    async getTextContent() { return { items: [], styles: {} } },
    cleanup() {},
  }
  const pdf = { numPages: 1, async getPage() { return page } }
  return { promise: Promise.resolve(pdf), async destroy() {} }
}

function failingDestroyTask(promise: Promise<unknown>, destroyed: boolean[]) {
  return {
    promise,
    async destroy() {
      destroyed.push(true)
      throw new Error('destroy failed')
    },
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function settledFlag(promise: Promise<unknown>) {
  let settled = false
  void promise.then(() => { settled = true }, () => { settled = true })
  return () => settled
}

function assertCorruptError(error: unknown, cause: Error): boolean {
  assert.ok(error instanceof ReaderError)
  assert.equal(error.code, 'corrupt-pdf')
  assert.equal(error.cause, cause)
  return true
}

test('pdf_visual_destroy_failure_keeps_classified_error', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-pdf-destroy-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'broken.pdf')
  await writeFile(filePath, makePdf('Hello PDF'))

  const corrupt = Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' })
  const password = Object.assign(new Error('No password given'), { name: 'PasswordException' })
  const scenarios: Array<{ code: string; cause?: Error; pages?: number }> = [
    { code: 'corrupt-pdf', cause: corrupt },
    { code: 'encrypted-pdf', cause: password },
    { code: 'pdf-too-many-pages', pages: 2001 },
  ]
  const destroyed: boolean[][] = []
  let next = 0
  const openDocument = () => {
    const scenario = scenarios[next]
    if (!scenario) return fakePdfDocument() as any
    const calls: boolean[] = []
    destroyed.push(calls)
    next += 1
    const promise = scenario.pages ? Promise.resolve({ numPages: scenario.pages }) : Promise.reject(scenario.cause)
    return failingDestroyTask(promise, calls) as any
  }
  const renderer = createPdfPageRenderer({ cacheDir: join(root, 'cache'), openDocument })

  for (const [index, scenario] of scenarios.entries()) {
    await assert.rejects(
      () => renderer.render({ bookId: 'book1', filePath, page: 1, scale: 1 }),
      (error: unknown) => {
        assert.ok(error instanceof ReaderError)
        assert.equal(error.code, scenario.code)
        if (scenario.cause) assert.equal(error.cause, scenario.cause)
        return true
      },
    )
    assert.deepEqual(destroyed[index], [true])
  }

  // 失败后清理 documentLoads 与 inflight，同一本书可以重试成功。
  const page = await renderer.render({ bookId: 'book1', filePath, page: 1, scale: 1 })
  assert.equal(page.pageCount, 1)
  assert.equal(next, scenarios.length)
})

test('parse_pdf_destroy_failure_keeps_classified_error', async () => {
  const corrupt = Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' })
  const password = Object.assign(new Error('No password given'), { name: 'PasswordException' })
  const cases: Array<{ code: string; cause?: Error; pages?: number }> = [
    { code: 'corrupt-pdf', cause: corrupt },
    { code: 'encrypted-pdf', cause: password },
    { code: 'pdf-too-many-pages', pages: 2001 },
  ]
  for (const entry of cases) {
    const destroyed: boolean[] = []
    const openDocument = () => {
      const promise = entry.pages ? Promise.resolve({ numPages: entry.pages }) : Promise.reject(entry.cause)
      return failingDestroyTask(promise, destroyed) as any
    }
    await assert.rejects(
      () => parsePdf(Buffer.from('%PDF-1.4'), 'broken.pdf', openDocument),
      (error: unknown) => {
        assert.ok(error instanceof ReaderError)
        assert.equal(error.code, entry.code)
        if (entry.cause) assert.equal(error.cause, entry.cause)
        return true
      },
    )
    assert.deepEqual(destroyed, [true])
  }
})

test('pdf_visual_waits_for_destroy_before_settling_load_failure', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-readpilot-pdf-destroy-order-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const filePath = join(root, 'broken.pdf')
  await writeFile(filePath, makePdf('Hello PDF'))
  const corrupt = Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' })

  for (const rejectDestroy of [false, true]) {
    const started = deferred<boolean>()
    const gate = deferred<boolean>()
    let destroyCalls = 0
    const openDocument = () => ({
      promise: Promise.reject(corrupt),
      destroy() {
        destroyCalls += 1
        started.resolve(true)
        return gate.promise
      },
    })
    const renderer = createPdfPageRenderer({ cacheDir: join(root, 'cache'), openDocument: openDocument as any })
    const pending = renderer.render({ bookId: `book-${String(rejectDestroy)}`, filePath, page: 1, scale: 1 })
    const isSettled = settledFlag(pending)
    await started.promise
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(isSettled(), false, '加载失败后必须等 destroy 完成才 settle')
    if (rejectDestroy) gate.reject(new Error('destroy failed'))
    else gate.resolve(true)
    await assert.rejects(pending, error => assertCorruptError(error, corrupt))
    assert.equal(destroyCalls, 1)
  }
})

test('parse_pdf_waits_for_destroy_before_rejecting_load_failure', async () => {
  const corrupt = Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' })

  for (const rejectDestroy of [false, true]) {
    const started = deferred<boolean>()
    const gate = deferred<boolean>()
    let destroyCalls = 0
    const openDocument = () => ({
      promise: Promise.reject(corrupt),
      destroy() {
        destroyCalls += 1
        started.resolve(true)
        return gate.promise
      },
    })
    const pending = parsePdf(Buffer.from('%PDF-1.4'), 'broken.pdf', openDocument as any)
    const isSettled = settledFlag(pending)
    await started.promise
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(isSettled(), false, '加载失败后必须等 destroy 完成才 settle')
    if (rejectDestroy) gate.reject(new Error('destroy failed'))
    else gate.resolve(true)
    await assert.rejects(pending, error => assertCorruptError(error, corrupt))
    assert.equal(destroyCalls, 1)
  }
})

test('parse_pdf_destroy_failure_keeps_success', async () => {
  const destroyed: boolean[] = []
  const pdf = {
    numPages: 1,
    async getMetadata() { return { info: {} } },
    async getOutline() { return null },
    async getPage() {
      return { view: [0, 0, 612, 792], async getTextContent() { return { items: [], styles: {} } } }
    },
  }
  const openDocument = () => failingDestroyTask(Promise.resolve(pdf), destroyed) as any
  const book = await parsePdf(Buffer.from('%PDF-1.4'), 'ok.pdf', openDocument)
  assert.equal(book.pageCount, 1)
  assert.equal(book.scanOnly, true)
  assert.deepEqual(destroyed, [true])
})
