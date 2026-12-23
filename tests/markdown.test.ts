import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMarkdownBlocks, parseMarkdownWithFences } from '../src/shared/markdown.ts'
import { parseBlocks } from '../src/host/modules/reading/formats.ts'
import { bindRuntime } from '../src/client/runtime.ts'
import { inline, renderBlocks, renderBlocksWithTranslations } from '../src/client/modules/markdown/render.ts'
import { rewriteInlineImages } from '../src/host/modules/reading/markdown-images.ts'

function bindFakeRuntime(): void {
  bindRuntime((name: string) => {
    if (name === 'react') {
      return {
        createElement: (type: any, props: any, ...children: any[]) => ({ type, props, children }),
        useState: () => [null, () => {}],
      }
    }
    if (name === 'react-dom') return { createPortal: (node: any) => node }
    return { Modal: null, Tooltip: null, Toast: null }
  })
}

const source = [
  'Setext 标题',
  '============',
  '',
  '## 标题',
  '',
  '| 名称 | 数量 |',
  '| --- | ---: |',
  '| 苹果 | 2 |',
  '',
  '- [ ] 待办',
  '- [x] 完成',
  '',
  '1. 第一项',
  '   - 嵌套项',
  '',
  '> 第一行',
  '> 第二行',
  '',
  '~~~ts',
  'const x = 1',
  '~~~',
  '',
  '~~删除~~ 和 https://example.com 以及 ![图](./cover.png)[^1]',
  '',
  '[^1]: 脚注内容',
].join('\n')

test('markdown_parser_handles_gfm_blocks', () => {
  const blocks = parseMarkdownBlocks(source)
  assert.equal(blocks.find(block => block.type === 'table')?.rows?.[1]?.[0], '苹果')
  assert.equal(blocks.filter(block => block.type === 'li' && block.checked === false).length, 1)
  assert.equal(blocks.filter(block => block.type === 'li' && block.checked === true).length, 1)
  assert.equal(blocks.find(block => block.type === 'li' && block.ordered)?.index, 1)
  assert.equal(blocks.find(block => block.type === 'li' && block.indent === 1)?.text, '嵌套项')
  assert.equal(blocks.find(block => block.type === 'quote')?.text, '第一行\n第二行')
  assert.equal(blocks.find(block => block.type === 'code')?.lang, 'ts')
  assert.equal(blocks.find(block => block.type === 'h')?.level, 1)
  assert.equal(blocks.find(block => block.type === 'footnote')?.footnoteId, '1')
})

test('host_markdown_blocks_share_gfm_parser', () => {
  const blocks = parseBlocks(source, 'md')
  assert.equal(blocks.find(block => block.type === 'table')?.rows?.length, 2)
  assert.equal(blocks.filter(block => block.type === 'li').length, 4)
})

test('markdown_fences_close_only_with_matching_marker_and_length', () => {
  const backtick = parseMarkdownBlocks([
    '```ts',
    'const a = 1',
    '~~~',
    'const b = 2',
    '```',
  ].join('\n'))
  assert.equal(backtick.length, 1)
  assert.equal(backtick[0].type, 'code')
  assert.equal(backtick[0].lang, 'ts')
  assert.equal(backtick[0].text, 'const a = 1\n~~~\nconst b = 2')

  const tilde = parseMarkdownBlocks([
    '~~~',
    '```',
    'const c = 3',
    '~~~',
  ].join('\n'))
  assert.equal(tilde.length, 1)
  assert.equal(tilde[0].type, 'code')
  assert.equal(tilde[0].text, '```\nconst c = 3')

  const shortClose = parseMarkdownBlocks([
    '````',
    'a',
    '```',
    '~~~',
    '```',
    '````',
  ].join('\n'))
  assert.equal(shortClose.length, 1)
  assert.equal(shortClose[0].type, 'code')
  assert.equal(shortClose[0].text, 'a\n```\n~~~\n```')
})

test('markdown_renderer_keeps_safe_inline_nodes_and_block_indexes', () => {
  bindFakeRuntime()
  const nodes = renderBlocks(parseMarkdownBlocks(source), 'doc')
  const table = nodes.find(node => node.type === 'table')
  assert.equal(table.children[0].type, 'thead')
  const task = nodes.find(node => node.type === 'div' && node.props.className.includes('task'))
  assert.equal(task.children[0].props.checked, false)
  const paragraph = nodes.find(node => node.type === 'p' && node.children.flat().some((child: any) => child.type === 's'))
  const inlineNodes = paragraph.children.flat()
  assert.ok(inlineNodes.some((child: any) => child.type === 's'))
  assert.ok(inlineNodes.some((child: any) => child.type === 'a'))
  assert.ok(inlineNodes.some((child: any) => child.type === 'img'))
  assert.ok(nodes.every(node => node.props['data-block-index'] !== undefined))
  assert.ok(nodes.some(node => node.type === 'div' && node.props.className === 'dsh-readpilot-footnote'))
  assert.ok(inline('**粗体**', 'x').some(node => node?.type === 'strong'))
})

test('markdown_inline_translation_nodes_keep_block_anchors', () => {
  bindFakeRuntime()
  const blocks = parseMarkdownBlocks('第一段\n\n第二段')
  const nodes = renderBlocksWithTranslations(blocks, 'doc', {
    0: { text: '第一段译文', loading: false, error: '' },
    1: { text: '', loading: true, error: '' },
  }, '翻译中…', false)
  assert.equal(nodes.length, 3)
  assert.equal(nodes[0].props['data-block-index'], 0)
  assert.equal(nodes[1].props.className, 'dsh-readpilot-block-translation')
  assert.equal(nodes[1].props['data-translation-index'], 0)
  assert.equal(nodes[2].props['data-block-index'], 1)
  assert.ok(!nodes.some(node => node.props?.className === 'dsh-readpilot-block-translation'
    && node.props['data-translation-index'] === 1))
})

test('client_inline_nests_code_spans_inside_emphasis_links_and_images', () => {
  bindFakeRuntime()
  const nodes = inline('**粗体 `代码` 粗体** [链接 `代码`](https://example.com/a) ![图 `注释`](./cover.png)', 'k')
  const strong = nodes.find((node: any) => node && node.type === 'strong')
  assert.ok(strong.children.flat().some((child: any) => child && child.type === 'code'))
  const anchor = nodes.find((node: any) => node && node.type === 'a')
  assert.equal(anchor.props.href, 'https://example.com/a')
  assert.ok(anchor.children.flat().some((child: any) => child && child.type === 'code'))
  const image = nodes.find((node: any) => node && node.type === 'img')
  assert.equal(image.props.src, './cover.png')
  assert.match(image.props.alt, /图 注释/)
  const keys = nodes.filter((node: any) => node && typeof node === 'object').map((node: any) => node.props.key)
  assert.equal(new Set(keys).size, keys.length)
  // 代码 span 内的图片与链接语法仍然按代码处理。
  const codeOnly = inline('`![x](./cover.png) [y](https://example.com)`', 'c')
  assert.equal(codeOnly.some((node: any) => node && (node.type === 'img' || node.type === 'a')), false)
})

test('large_paragraph_inline_rendering_avoids_argument_limit', () => {
  bindFakeRuntime()
  // 320KB 单段：旧实现一次展开 16 万个行内节点，触发 V8 参数上限 RangeError。
  const nodes = renderBlocks(parseMarkdownBlocks('x*a*'.repeat(80_000)), 'big')
  assert.equal(nodes.length, 1)
  assert.equal(nodes[0].type, 'p')
  assert.ok(nodes[0].children.flat().length >= 160_000)
})

test('markdown_fence_inside_list_deducts_container_indent', () => {
  // 列表容器已抬进 2 个空格，围栏在容器内仍只占 2 个空格，属于合法围栏。
  const list = parseMarkdownBlocks(['- 项一', '', '    ```ts', 'code line', '    ```', '', '正文'].join('\n'))
  const codes = list.filter(block => block.type === 'code')
  assert.equal(codes.length, 1)
  assert.equal(codes[0].lang, 'ts')
  assert.match(codes[0].text!, /code line/)

  // 顶层 4 空格缩进不是围栏。
  const topLevel = parseMarkdownBlocks(['正文', '', '    ```ts', 'code line', '    ```'].join('\n'))
  assert.equal(topLevel.some(block => block.type === 'code'), false)
})

test('table_rows_never_open_fences', () => {
  // 表头以 ``` 开头：表格行由块解析消费，不得开启围栏吞掉后续正文与代码块。
  const text = [
    '``` | 名称 |',
    '| --- | --- |',
    '| 苹果 | 2 |',
    '',
    '表格后的正文',
    '',
    '```js',
    'const a = 1',
    '```',
    '',
    '结尾段落',
  ].join('\n')
  const { blocks, fenceLines } = parseMarkdownWithFences(text)
  assert.equal(blocks.find(block => block.type === 'table')?.rows?.length, 2)
  const codes = blocks.filter(block => block.type === 'code')
  assert.equal(codes.length, 1)
  assert.equal(codes[0].lang, 'js')
  assert.equal(codes[0].text, 'const a = 1')
  assert.deepEqual(blocks.filter(block => block.type === 'p').map(block => block.text), ['表格后的正文', '结尾段落'])
  assert.deepEqual(fenceLines, [false, false, false, false, false, false, true, true, true, false, false])
})

test('table_rows_leave_list_container', () => {
  // 表格行里的无缩进行才是列表结束点：消费表格行时也要退出容器，
  // 否则其后的顶层 4 空格围栏被剥成合法围栏，真实标题被当代码吞掉。
  const text = [
    '# 第一章',
    '',
    '- 列表项',
    '  | 名称 | 数量 |',
    '  | --- | --- |',
    '| 苹果 | 2 |',
    '',
    '    ```ts',
    '# 第二章',
    '    ```',
  ].join('\n')
  const { blocks, fenceLines } = parseMarkdownWithFences(text)
  assert.equal(blocks.filter(block => block.type === 'table').length, 1)
  assert.equal(blocks.some(block => block.type === 'code'), false)
  assert.deepEqual(blocks.filter(block => block.type === 'h').map(block => block.text), ['第一章', '第二章'])
  assert.deepEqual(fenceLines, [false, false, false, false, false, false, false, false, false, false])

  // 分隔行也由表格消费：无缩进分隔行同样结束列表。
  const viaSeparator = parseMarkdownWithFences([
    '- 列表项',
    '  | 名称 | 数量 |',
    '| --- | --- |',
    '  | 苹果 | 2 |',
    '',
    '    ```ts',
    '# 真标题',
  ].join('\n'))
  assert.equal(viaSeparator.blocks.some(block => block.type === 'code'), false)
  assert.deepEqual(viaSeparator.blocks.filter(block => block.type === 'h').map(block => block.text), ['真标题'])
})

test('nested_list_table_row_fallback_keeps_outer_fence', () => {
  // 内层容器（4 空格）的表格数据行退到外层缩进（2 空格）时只退出内层，
  // 外层内 4 空格围栏仍是代码，代码里的 `#` 不切章。
  const text = [
    '# 第一章',
    '',
    '- 外层项',
    '  - 内层项',
    '    | 名称 | 数量 |',
    '    | --- | --- |',
    '  | 苹果 | 2 |',
    '',
    '    ```ts',
    '# 假标题',
    'const a = 1',
    '    ```',
  ].join('\n')
  const { blocks, fenceLines } = parseMarkdownWithFences(text)
  assert.equal(blocks.filter(block => block.type === 'table').length, 1)
  assert.deepEqual(blocks.filter(block => block.type === 'code').map(block => block.text), ['# 假标题\nconst a = 1'])
  assert.equal(blocks.some(block => block.type === 'h' && block.text === '假标题'), false)
  assert.deepEqual(fenceLines, [false, false, false, false, false, false, false, false, true, true, true, true])

  // 顶层 4 空格缩进仍不是围栏。
  const topLevel = parseMarkdownWithFences(['正文', '', '    ```ts', '# 仍是标题'].join('\n'))
  assert.equal(topLevel.blocks.some(block => block.type === 'code'), false)
  assert.deepEqual(topLevel.blocks.filter(block => block.type === 'h').map(block => block.text), ['仍是标题'])
})

test('footnote_lines_never_open_fences', () => {
  // 脚注续行里的围栏标记属于脚注文本，不能开启围栏吞掉后面的正文与代码块。
  const text = [
    '正文[^1]',
    '',
    '[^1]: 脚注内容',
    '  ```ts',
    '  仍在脚注里',
    '',
    '脚注后的正文',
    '',
    '```js',
    'const b = 2',
    '```',
  ].join('\n')
  const { blocks, fenceLines } = parseMarkdownWithFences(text)
  assert.equal(blocks.find(block => block.type === 'footnote')?.text, '脚注内容\n```ts\n仍在脚注里')
  const codes = blocks.filter(block => block.type === 'code')
  assert.equal(codes.length, 1)
  assert.equal(codes[0].lang, 'js')
  assert.equal(codes[0].text, 'const b = 2')
  assert.ok(blocks.some(block => block.type === 'p' && block.text === '脚注后的正文'))
  assert.equal(fenceLines[3], false)
  assert.equal(fenceLines[4], false)
})

test('fence_lines_come_from_block_pass', () => {
  // 列表容器内 4 空格围栏仍是代码，代码里的 `#` 被标记在围栏内。
  const inList = parseMarkdownWithFences(['- 项', '', '    ```ts', '# 代码里的标题', '    ```', '', '# 真标题'].join('\n'))
  assert.deepEqual(inList.fenceLines, [false, false, true, true, true, false, false])
  assert.equal(inList.blocks.find(block => block.type === 'code')?.text, '# 代码里的标题')
  assert.deepEqual(inList.blocks.filter(block => block.type === 'h').map(block => block.text), ['真标题'])

  // 顶层 4 空格缩进不是围栏，其中的标题仍是标题。
  const topLevel = parseMarkdownWithFences(['正文', '', '    ```ts', '# 仍是标题'].join('\n'))
  assert.deepEqual(topLevel.fenceLines, [false, false, false, false])
  assert.deepEqual(topLevel.blocks.filter(block => block.type === 'h').map(block => block.text), ['仍是标题'])
})

test('markdown_fences_accept_info_strings_in_both_parsers', () => {
  const text = [
    '```js title',
    '# 代码里的标题',
    '![代码里的图](img/a.png)',
    '```',
    '',
    '~~~js title',
    '# 波浪线里的标题',
    '~~~',
    '',
    '# 真标题',
  ].join('\n')
  const blocks = parseMarkdownBlocks(text)
  assert.deepEqual(blocks.filter(block => block.type === 'h').map(block => block.text), ['真标题'])
  assert.equal(blocks.some(block => block.type === 'image'), false)
  const codes = blocks.filter(block => block.type === 'code')
  assert.equal(codes.length, 2)
  assert.equal(codes[0].lang, 'js')
  assert.equal(codes[0].text, '# 代码里的标题\n![代码里的图](img/a.png)')
  assert.equal(codes[1].lang, 'js')
  assert.equal(codes[1].text, '# 波浪线里的标题')

  // 反引号围栏的 info string 不允许含反引号，这行按段落而不是围栏处理。
  const notFence = parseMarkdownBlocks(['```js `x`', '正文'].join('\n'))
  assert.equal(notFence.some(block => block.type === 'code'), false)
  assert.match(notFence[0].text!, /```js `x`/)
})

test('inline_code_spans_follow_backtick_runs', () => {
  const resolve = (src: string) => `/api/book-asset?path=${encodeURIComponent(src)}`
  const withCodeInAlt = rewriteInlineImages('![a `b`](img/x.png)', resolve)
  assert.match(withCodeInAlt, /!\[a `b`\]\(\/api\/book-asset\?path=img%2Fx\.png\)/)

  assert.equal(rewriteInlineImages('`` ![a](img/x.png) ``', resolve), '`` ![a](img/x.png) ``')
  assert.equal(rewriteInlineImages('` ![a](img/x.png) `', resolve), '` ![a](img/x.png) `')

  const paragraph = rewriteInlineImages('正文 ![a](img/x.png) 继续', resolve)
  assert.match(paragraph, /正文 /)
  assert.match(paragraph, /!\[a\]\(\/api\/book-asset\?path=img%2Fx\.png\)/)
})

test('client_inline_code_spans_follow_backtick_runs', () => {
  bindFakeRuntime()
  const nodes = inline('`` ![a](x.png) `` 与 `![b](y.png)`', 'k')
  const codes = nodes.filter((node: any) => node && node.type === 'code')
  assert.deepEqual(codes.map((node: any) => node.children[0]), ['![a](x.png)', '![b](y.png)'])
  assert.equal(new Set(codes.map((node: any) => node.props.key)).size, codes.length)
  assert.equal(nodes.some((node: any) => node && node.type === 'img'), false)
  assert.equal(inline('`` a ` b ``', 'k')[0].children[0], 'a ` b')
})

test('images_crossing_code_span_boundaries_are_not_rewritten', () => {
  const resolve = (src: string) => `/api/book-asset?path=${encodeURIComponent(src)}`
  // 代码 span 从 alt 内开始并覆盖目的地：整段图片语法按代码处理，不改写。
  const covered = '![a `b](img/x.png) 末`'
  assert.equal(rewriteInlineImages(covered, resolve), covered)
  // 起点在代码 span 内时同样保留。
  assert.equal(rewriteInlineImages('`开头 ![a](img/x.png)`', resolve), '`开头 ![a](img/x.png)`')
})

test('unclosed_backtick_runs_stay_linear', () => {
  // 每个长度只出现一次且无等长闭合：旧实现每个 run 都重扫后缀，2MB 输入呈平方。
  const parts: string[] = []
  let total = 0
  for (let length = 1; total < 2_000_000; length += 1) {
    parts.push('`'.repeat(length), 'x')
    total += length + 1
  }
  const text = parts.join('')
  const started = performance.now()
  const result = rewriteInlineImages(text, src => `asset:${src}`)
  const elapsed = performance.now() - started
  assert.equal(result, text)
  assert.ok(elapsed < 1500, `2MB 无闭合反引号耗时 ${Math.round(elapsed)}ms`)
})

test('relative_inline_images_are_rewritten', () => {
  const result = rewriteInlineImages('![图](cover.png) ![外链](https://example.com/a.png)', src => `/api/book-asset?path=${encodeURIComponent(src)}`)
  assert.match(result, /\/api\/book-asset\?path=cover\.png/)
  assert.match(result, /https:\/\/example\.com\/a\.png/)
})
