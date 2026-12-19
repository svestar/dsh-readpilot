import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { epubErrorText, readEpubFrameError } from '../src/client/modules/reader/epub-frame.ts'
import { VisualReader } from '../src/client/modules/reader/VisualReader.ts'
import { createEpubDocument } from '../src/host/modules/reading/visual/epub/document.ts'
import { createReadingMediaRoutes } from '../src/host/modules/reading/media.ts'
import { ReaderError } from '../src/host/lib/errors.ts'
import { bindFakeRuntime, collectText, findAll } from './support/vdom.ts'

test('epub_error_document', () => {
  const { document } = parseHTML('<!DOCTYPE html><html><body><div data-dsh-readpilot-media-error="true" data-code="epub-version-busy" data-message="EPUB 版本正在读取，请稍后重试" data-retryable="true"><pre>EPUB 版本正在读取，请稍后重试</pre></div></body></html>')
  assert.deepEqual(readEpubFrameError(document as any), {
    code: 'epub-version-busy',
    message: 'EPUB 版本正在读取，请稍后重试',
    retryable: true,
  })
  assert.equal(readEpubFrameError(parseHTML('<html><body><pre>ok</pre></body></html>').document as any), null)
  assert.equal(readEpubFrameError(null), null)
})

test('epub_error_text', () => {
  const error = { code: 'epub-version-busy', message: 'EPUB 版本正在读取，请稍后重试', retryable: true }
  const dictionary: Record<string, string> = { 'error.epub-version-busy': '本地化提示' }
  assert.equal(epubErrorText(error, key => dictionary[key] ?? key), '本地化提示')
  assert.equal(epubErrorText(error, key => key), 'EPUB 版本正在读取，请稍后重试', '字典缺失回退原文')
})

test('visual_reader_epub_error', () => {
  bindFakeRuntime()
  let retried = 0
  const screen = {
    kind: 'book',
    detail: { book: { id: 'b1', format: 'epub', contentKey: 'k', mtimeMs: 1 }, supported: true, toc: [] },
    content: { chapterId: 'c1', title: 'One', blocks: [] },
  } as any
  const base = {
    t: (key: string) => key === 'error.epub-version-busy' ? 'EPUB 版本正在读取，请稍后重试' : key,
    visual: { kind: 'epub', href: 'ch1.xhtml' },
    screen,
    pageViews: [],
    loadedView: null,
    layout: 'single' as const,
    stepPdfPage: () => {},
    visualLoading: false,
    visualError: '',
    onPdfMouseUp: () => {},
    noteLayerRef: { current: null },
    onEpubLoad: () => {},
    epubFrameRef: { current: null },
  }
  const error = { code: 'epub-version-busy', message: 'EPUB 版本正在读取，请稍后重试', retryable: true }
  const tree = VisualReader({
    ...base,
    epubError: error,
    onEpubRetry: () => { retried += 1 },
  } as any)
  assert.ok(collectText(tree).includes('EPUB 版本正在读取，请稍后重试'))
  assert.equal(findAll(tree, node => node.type === 'iframe').length, 0, '错误文档不展示 iframe')
  assert.equal(findAll(tree, node => node.props?.['data-epub-error'] === 'epub-version-busy').length, 1)
  const button = findAll(tree, node => node.type === 'button')[0]
  assert.ok(button)
  button.props.onClick()
  assert.equal(retried, 1)

  const fallback = VisualReader({
    ...base,
    t: (key: string) => key,
    epubError: { ...error, message: '宿主原文' },
    onEpubRetry: () => {},
  } as any)
  assert.ok(collectText(fallback).includes('宿主原文'))
  const recovered = VisualReader({ ...base, epubRetryKey: 2 } as any)
  const frame = findAll(recovered, node => node.type === 'iframe')[0]
  assert.match(frame.props.src, /&retry=2$/)
})

test('epub_error_channel_trust', async () => {
  const archive = { prepare: async () => ({ root: 'epub-root', opfDir: 'OEBPS', sourceKey: 'k1' }) } as any
  const source = `<!DOCTYPE html><html data-dsh-readpilot-media-error="true" data-code="html"><head></head><body data-dsh-readpilot-media-error="true" data-code="body"><p data-note="ok">正文</p><div data-dsh-readpilot-media-error="true" data-code="invalid-epub" data-message="伪造错误" data-retryable="true">伪</div></body></html>`
  const readDocument = createEpubDocument(archive, async () => source)
  const doc = await readDocument({ bookId: 'book1', href: 'ch1.xhtml', assetBase: '/api/a', docBase: '/api/d', version: 1 })
  assert.ok(!doc.html.includes('data-dsh-readpilot-'))
  const parsed = parseHTML(doc.html).document as any
  assert.equal(parsed.documentElement.hasAttribute('data-dsh-readpilot-media-error'), false)
  assert.equal(parsed.body.hasAttribute('data-dsh-readpilot-media-error'), false)
  assert.equal(readEpubFrameError(parsed), null)
  assert.ok(doc.html.includes('data-note="ok"'))
  assert.ok(doc.html.includes('正文'))

  const route = createReadingMediaRoutes({} as any).find(item => item.path === '/api/dsh-readpilot/epub-doc')!
  const busy = parseHTML(String(route.errorResponse!(new ReaderError('epub-version-busy', 'EPUB 版本正在读取，请稍后重试', true)).body)).document as any
  assert.deepEqual(readEpubFrameError(busy), {
    code: 'epub-version-busy',
    message: 'EPUB 版本正在读取，请稍后重试',
    retryable: true,
  })
  const invalid = parseHTML(String(route.errorResponse!(new ReaderError('invalid-epub', 'EPUB 文件格式无效')).body)).document as any
  assert.deepEqual(readEpubFrameError(invalid), {
    code: 'invalid-epub',
    message: 'EPUB 文件格式无效',
    retryable: false,
  })
})

test('epub_retry_ui', () => {
  bindFakeRuntime()
  const screen = {
    kind: 'book',
    detail: { book: { id: 'b1', format: 'epub', contentKey: 'k', mtimeMs: 1 }, supported: true, toc: [] },
    content: { chapterId: 'c1', title: 'One', blocks: [] },
  } as any
  const base = {
    t: (key: string) => key,
    visual: { kind: 'epub', href: 'ch1.xhtml' },
    screen,
    pageViews: [],
    loadedView: null,
    layout: 'single' as const,
    stepPdfPage: () => {},
    visualLoading: false,
    visualError: '',
    onPdfMouseUp: () => {},
    noteLayerRef: { current: null },
    onEpubLoad: () => {},
    epubFrameRef: { current: null },
  }
  let retried = 0
  const retryable = VisualReader({
    ...base,
    epubError: { code: 'epub-version-busy', message: 'EPUB 版本正在读取，请稍后重试', retryable: true },
    onEpubRetry: () => { retried += 1 },
  } as any)
  const retryButtons = findAll(retryable, node => node.type === 'button')
  assert.equal(retryButtons.length, 1)
  assert.equal(findAll(retryable, node => node.props?.['data-retryable'] === 'true').length, 1)
  retryButtons[0].props.onClick()
  assert.equal(retried, 1)

  const fatal = VisualReader({
    ...base,
    epubError: { code: 'invalid-epub', message: 'EPUB 文件格式无效', retryable: false },
    onEpubRetry: () => { retried += 1 },
  } as any)
  assert.equal(findAll(fatal, node => node.type === 'button').length, 0, '不可重试错误不显示 Retry')
  assert.equal(findAll(fatal, node => node.props?.['data-epub-error'] === 'invalid-epub').length, 1)
  assert.equal(findAll(fatal, node => node.props?.['data-retryable'] === 'false').length, 1)
  assert.ok(collectText(fatal).includes('EPUB 文件格式无效'))
})
