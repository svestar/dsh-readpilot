import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { epubErrorText, readEpubFrameError } from '../src/client/modules/reader/epub-frame.ts'
import { VisualReader } from '../src/client/modules/reader/VisualReader.ts'
import { createEpubDocument } from '../src/host/modules/reading/visual/epub/document.ts'
import { createReadingMediaRoutes } from '../src/host/modules/reading/media.ts'
import { ReaderError } from '../src/host/lib/errors.ts'
import { bindFakeRuntime, collectText, findAll } from './support/vdom.ts'

/** 除根元素上的服务端 document 标记外，书内容不得残留 data-dsh-readpilot* 属性。 */
function assertOnlyDocumentMarker(parsed: any): void {
  assert.ok(parsed.documentElement.hasAttribute('data-dsh-readpilot-document'), '根元素带 document 标记')
  for (const element of parsed.querySelectorAll('*')) {
    for (const attribute of Array.from(element.attributes ?? [])) {
      const name = String((attribute as any).name)
      if (!name.startsWith('data-dsh-readpilot')) continue
      assert.equal(name, 'data-dsh-readpilot-document')
      assert.equal(element, parsed.documentElement, '标记只允许出现在根元素')
    }
  }
}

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
  const parsed = parseHTML(doc.html).document as any
  assertOnlyDocumentMarker(parsed)
  assert.equal(parsed.querySelectorAll('[data-dsh-readpilot-media-error]').length, 0)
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

test('epub_rdata', async () => {
  const archive = { prepare: async () => ({ root: 'epub-root', opfDir: 'OEBPS', sourceKey: 'k1' }) } as any
  const payloads = [
    '&lt;/title&gt;&lt;div data-dsh-readpilot-media-error="true" data-code="epub-version-busy" data-message="x" data-retryable="true"&gt;&lt;/div&gt;',
    '&lt;/title&gt;&lt;img src="https://evil.example/p.png" data-dsh-readpilot-media-error="true" data-code="fake"&gt;',
    '&lt;/title&gt;&lt;img src="https://evil.example/q.png"&gt;',
  ]
  for (const payload of payloads) {
    const source = `<!DOCTYPE html><html><head><title>Safe ${payload}</title></head><body><h1>Chapter</h1><p>正文</p></body></html>`
    const doc = await createEpubDocument(archive, async () => source)({
      bookId: 'book1', href: 'ch1.xhtml', assetBase: '/api/a', docBase: '/api/d', version: 1,
    })
    const parsed = parseHTML(doc.html).document as any
    assert.equal(parsed.querySelectorAll('[data-dsh-readpilot-media-error]').length, 0)
    assert.equal(readEpubFrameError(parsed), null)
    assert.equal(parsed.querySelectorAll('img').length, 0, '实体不会在二次解析中变成真实元素')
    assert.ok(!doc.html.includes('<img'))
    assertOnlyDocumentMarker(parsed)
    for (const element of parsed.querySelectorAll('*')) {
      const src = element.getAttribute?.('src')
      assert.ok(!(src && /^(?:[a-z]+:)?\/\//i.test(src)), '不存在未重写的远程 src')
    }
    assert.ok(parsed.querySelector('title').textContent.includes('Safe'))
    assert.equal(parsed.querySelector('h1').textContent, 'Chapter')
    assert.ok(parsed.body.textContent.includes('正文'))
  }
  const normalSource = '<!DOCTYPE html><html><head><title>A &amp; B &lt; C</title></head><body><svg><title>S &amp; T</title></svg></body></html>'
  const normal = await createEpubDocument(archive, async () => normalSource)({
    bookId: 'book1', href: 'ch1.xhtml', assetBase: '/api/a', docBase: '/api/d', version: 1,
  })
  const normalParsed = parseHTML(normal.html).document as any
  assert.equal(normalParsed.querySelector('head title').textContent, 'A & B < C')
  assert.equal(normalParsed.querySelector('svg title').textContent, 'S & T')
})

test('epub_plain_error', async () => {
  const archive = { prepare: async () => ({ root: 'epub-root', opfDir: 'OEBPS', sourceKey: 'k1' }) } as any
  const readDocument = createEpubDocument(archive, async () => { throw new Error('ENOENT: open C:\\secret\\ch1.xhtml') })
  const service = {
    epubDocument: (payload: any) => readDocument({ bookId: payload.bookId, href: payload.href, assetBase: '/api/a', docBase: '/api/d', version: 1 }),
  }
  const route = createReadingMediaRoutes(service as any).find(item => item.path === '/api/dsh-readpilot/epub-doc')!
  for (const query of ['href=ch1.xhtml', 'href=']) {
    const error = await route.load(new URL(`http://127.0.0.1/api/dsh-readpilot/epub-doc?bookId=book1&${query}`))
      .then(() => null, (reason: unknown) => reason)
    assert.ok(error instanceof Error)
    const failure = route.errorResponse!(error)
    assert.equal(failure.status, 500)
    const body = String(failure.body)
    assert.doesNotMatch(body, /ENOENT|secret|ch1\.xhtml|href is required/i)
    assert.deepEqual(readEpubFrameError(parseHTML(body).document as any), {
      code: 'media-error',
      message: '插件内部错误',
      retryable: false,
    })
    assert.ok(body.includes('<pre>插件内部错误</pre>'))
  }
  const transient = route.errorResponse!(Object.assign(new Error('ENOENT: open C:\\secret\\ch1.xhtml'), { retryable: true }))
  assert.equal(transient.status, 500)
  assert.doesNotMatch(String(transient.body), /ENOENT|secret|ch1\.xhtml/i)
  assert.deepEqual(readEpubFrameError(parseHTML(String(transient.body)).document as any), {
    code: 'media-error',
    message: '插件内部错误',
    retryable: true,
  })
  const busy = route.errorResponse!(new ReaderError('epub-version-busy', 'EPUB 版本正在读取，请稍后重试', true))
  assert.equal(busy.status, 400)
  assert.deepEqual(readEpubFrameError(parseHTML(String(busy.body)).document as any), {
    code: 'epub-version-busy',
    message: 'EPUB 版本正在读取，请稍后重试',
    retryable: true,
  })
})

test('epub_legacy_500', () => {
  assert.deepEqual(readEpubFrameError(parseHTML('<html><body><pre>插件内部错误</pre></body></html>').document as any), {
    code: 'media-error',
    message: '插件内部错误',
    retryable: false,
  })
  assert.deepEqual(readEpubFrameError(parseHTML('<pre>插件内部错误</pre>').document as any), {
    code: 'media-error',
    message: '插件内部错误',
    retryable: false,
  })
  assert.equal(readEpubFrameError(parseHTML('<html><body><pre>正文</pre></body></html>').document as any), null)
  assert.equal(readEpubFrameError(parseHTML('<html><body><h1>Chapter</h1><pre>插件内部错误</pre></body></html>').document as any), null)
  assert.equal(readEpubFrameError(parseHTML('<html><body><pre>插件内部错误</pre><p>extra</p></body></html>').document as any), null)
})

function fakeArchive() {
  return { prepare: async () => ({ root: 'epub-root', opfDir: 'OEBPS', sourceKey: 'k1' }) } as any
}

const documentRequest = { bookId: 'book1', href: 'ch1.xhtml', assetBase: '/api/a', docBase: '/api/d', version: 1 }

test('epub_shadow_sanitized', async () => {
  const source = '<!DOCTYPE html><html><head><style>p{background:url(https://evil.example/c.png)}</style></head><body><p>正文</p>'
    + '<template shadowrootmode="open"><img src="https://evil.example/x.png"><iframe src="https://evil.example/f"></iframe><script>1</script><p>影子内容</p></template>'
    + '<template><p>普通模板</p></template></body></html>'
  const doc = await createEpubDocument(fakeArchive(), async () => source)(documentRequest)
  assert.ok(!doc.html.includes('<template'), 'template 元素整体移除')
  assert.ok(!doc.html.toLowerCase().includes('shadowrootmode'), '声明式 shadow DOM 无法激活')
  assert.ok(!doc.html.includes('evil.example'), '未清洗的远程资源不会残留')
  assert.ok(!doc.html.includes('影子内容'))
  assert.ok(!doc.html.includes('普通模板'), '普通 template 内容一并移除')
  const parsed = parseHTML(doc.html).document as any
  assert.equal(parsed.querySelectorAll('template, script, iframe, img').length, 0)
  assert.ok(parsed.body.textContent.includes('正文'))
  assertOnlyDocumentMarker(parsed)
  assert.equal(readEpubFrameError(parsed), null)
})

test('epub_smil_removed', async () => {
  const source = '<!DOCTYPE html><html><body><svg xmlns="http://www.w3.org/2000/svg">'
    + '<a href="ch1.xhtml"><set attributeName="href" to="https://evil.example/t" begin="0s"/></a>'
    + '<image href="pic.png"><animate attributeName="href" values="https://evil.example/u" dur="1s"/></image>'
    + '</svg></body></html>'
  const doc = await createEpubDocument(fakeArchive(), async () => source)(documentRequest)
  const html = doc.html.replaceAll('&amp;', '&')
  assert.doesNotMatch(html, /<(?:set|animate|animateTransform|animateMotion|discard)\b/, 'SMIL 动画元素整体移除')
  assert.ok(!html.includes('evil.example'), '运行期改写的远程 URL 不会残留')
  assert.ok(html.includes('/api/d?bookId=book1&href=ch1.xhtml'), '静态章节链接仍为重写后的本地地址')
  assert.ok(html.includes('/api/a?bookId=book1&path=OEBPS%2Fpic.png'), '静态图片仍为重写后的本地地址')
  assert.equal(readEpubFrameError(parseHTML(doc.html).document as any), null)
})

test('epub_doc_marker', async () => {
  const plain = await createEpubDocument(fakeArchive(), async () => '<!DOCTYPE html><html><body><pre>插件内部错误</pre></body></html>')(documentRequest)
  const plainParsed = parseHTML(plain.html).document as any
  assertOnlyDocumentMarker(plainParsed)
  assert.equal(readEpubFrameError(plainParsed), null, '合法章节的单个 pre 不被当作旧错误页')

  const spoof = '<!DOCTYPE html><html data-dsh-readpilot-document=""><body><div data-dsh-readpilot-document="">伪造</div><pre>插件内部错误</pre></body></html>'
  const spoofed = await createEpubDocument(fakeArchive(), async () => spoof)(documentRequest)
  assert.equal((spoofed.html.match(/data-dsh-readpilot-document/g) ?? []).length, 1, '书内伪造标记被剥离，服务端注入唯一标记')
  const spoofedParsed = parseHTML(spoofed.html).document as any
  assertOnlyDocumentMarker(spoofedParsed)
  assert.equal(readEpubFrameError(spoofedParsed), null)

  assert.deepEqual(readEpubFrameError(parseHTML('<html><body><pre>插件内部错误</pre></body></html>').document as any), {
    code: 'media-error',
    message: '插件内部错误',
    retryable: false,
  })
  const structured = parseHTML('<html data-dsh-readpilot-document=""><body><div data-dsh-readpilot-media-error="true" data-code="epub-version-busy" data-message="忙" data-retryable="true"></div></body></html>').document as any
  assert.deepEqual(readEpubFrameError(structured), { code: 'epub-version-busy', message: '忙', retryable: true }, '结构化错误优先于标记')
})
