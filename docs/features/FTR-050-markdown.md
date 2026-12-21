# Markdown 语法

- **ID：** FTR-050
- **名称：** Markdown 语法
- **状态：** active
- **代码：** `src/shared/markdown.ts`（`parseMarkdownBlocks`）；`src/shared/markdown-fence.ts`（`matchFenceOpen`）；`src/shared/code-span.ts`（`codeSpanRanges`、`overlapsCodeSpan`）；`src/host/modules/reading/formats.ts`（`parseBlocks`、`splitMarkdownChapters`）；`src/client/modules/markdown/render.ts`（`inline`、`renderBlocks`）；`src/host/modules/reading/markdown-images.ts`（`rewriteInlineImages`）
- **测试：** `tests/markdown.test.ts`；`tests/markdown-images.test.ts`；`tests/formats.test.ts`；`tests/smoke.test.ts`；`tests/api-reading.test.ts`

## 行为

块模型见 [ADR-023](../decisions/ADR-023-markdown-blocks.md)；`parseMarkdownBlocks` 供 Markdown 与聊天/长笔记共用，客户端按 `data-block-index` 渲染。

支持：

- 标题（1–6 级与 setext）、段落、分隔线、引用与列表（有序/无序/任务/缩进嵌套）；
- 围栏代码块：3 个以上同字符（反引号或 `~`）开启，前导空白最多 3 个空格，info string 首词作语言（反引号围栏不含反引号）；闭合行同字符、同样最多 3 个空格且不短于开启长度；
- 管道表格；
- 粗体、斜体、删除线、行内代码、链接、自动链接、行内图片；行内代码按反引号长度配对，Host 与客户端共用规则；
- 相对行内图片与独立图片块重写为 `book-asset` URL（版本取图片 `mtimeMs` 与大小，缺失回退书 `contentKey`）；外链、data URL、`/api/` 与绝对路径原样，代码块与代码 span 内不改写；
- 脚注引用与定义（支持缩进续行）。

链接只接受 `http:`、`https:`、`mailto:`、`#`；图片拒绝脚本协议，允许 HTTP、`/api/`、相对路径与 data URL。原始 HTML 按文本显示。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `parseMarkdownBlocks` | `src/shared/markdown.ts:parseMarkdownBlocks` | 顶层块解析 |
| `matchFenceOpen` | `src/shared/markdown-fence.ts:matchFenceOpen` | 围栏与 info string |
| `codeSpanRanges` | `src/shared/code-span.ts:codeSpanRanges` | 行内代码 span 配对 |
| `renderBlocks` | `src/client/modules/markdown/render.ts:renderBlocks` | 块渲染 |
| `rewriteInlineImages` | `src/host/modules/reading/markdown-images.ts:rewriteInlineImages` | 重写行内图片 |

## 约束与失败行为

不支持数学公式、Mermaid 与完整 CommonMark；围栏内 `#` 不切章，4 个以上空格缩进的行不是围栏；嵌套列表按缩进展示。表格/列表的 `text` 是条目拼接，块内偏移与纯段落不等价。代码 span 覆盖图片起点或目的地时不重写。

## 验收与测试

- 正常：表格、任务列表、嵌套/有序列表、引用与代码语言解析正确（`markdown_parser_handles_gfm_blocks`）。
- 正常：Host 章节使用同一解析器（`host_markdown_blocks_share_gfm_parser`）。
- 边界：更短或不匹配的围栏不提前闭合（`markdown_fences_close_only_with_matching_marker_and_length`）；围栏内 `#` 不切章（`markdown_fences_accept_info_strings_in_both_parsers`、`markdown_fence_info_string_keeps_chapter_split`）。
- 边界：4 空格缩进不构成围栏、3 空格可以，缩进的闭合行同样受限（`markdown_fence_allows_at_most_three_leading_spaces`）。
- 正常：渲染保留块索引与删除线、自动链接、安全图片（`markdown_renderer_keeps_safe_inline_nodes_and_block_indexes`）。
- 正常：书内相对图片重写为 book-asset，外链、data URL 与 `/api/` 保持原样（`chapter_keeps_external_and_data_image_blocks`）。
- 边界：代码块与行内代码中的图片语法原样（`image_syntax_inside_code_is_left_alone`）；双反引号 span 内不改写、alt 含反引号仍改写（`inline_code_spans_follow_backtick_runs`）。
- 边界：客户端把多反引号 span 渲染为行内代码而非图片（`client_inline_code_spans_follow_backtick_runs`）；span 从 alt 内开始覆盖目的地时不重写（`images_crossing_code_span_boundaries_are_not_rewritten`）。
- 边界：大量不同长度且无闭合的反引号近线性完成（`unclosed_backtick_runs_stay_linear`）；`~~~` 块中的 `#` 不产生伪章节（`markdown_tilde_fence_keeps_chapter_split`）。
- 正常：章节内相对行内图片重写为 book-asset（`smoke_markdown_inline_images_are_rewritten_to_book_assets`）；图片缺失回退书内容指纹（`chapter_image_url_uses_content_key`）。
