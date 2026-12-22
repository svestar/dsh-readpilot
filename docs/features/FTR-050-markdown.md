# Markdown 语法

- **ID：** FTR-050
- **名称：** Markdown 语法
- **状态：** active
- **代码：** `src/shared/markdown.ts`（`parseMarkdownBlocks`）；`src/shared/markdown-fence.ts`（`scanMarkdownFences`）；`src/shared/code-span.ts`（`codeSpanRanges`、`codeSpanAt`）；`src/host/modules/reading/formats.ts`（`parseBlocks`、`splitMarkdownChapters`）；`src/client/modules/markdown/inline.ts`（`inline`、`parseInline`）；`src/client/modules/markdown/render.ts`（`renderBlocks`）；`src/host/modules/reading/markdown-images.ts`（`rewriteInlineImages`）
- **测试：** `tests/markdown.test.ts`；`tests/markdown-images.test.ts`；`tests/formats.test.ts`；`tests/smoke.test.ts`；`tests/api-reading.test.ts`

## 行为

块模型见 [ADR-023](../decisions/ADR-023-markdown-blocks.md)；客户端按 `data-block-index` 渲染：

- 标题（1–6 级与 setext）、段落、分隔线、引用与列表（有序/无序/任务/嵌套）；
- 围栏代码块：3 个以上同字符（反引号或 `~`）开启，前导空白相对列表容器最多 3 个空格，info string 首词作语言；闭合行同字符且不短于开启长度；
- 管道表格；
- 粗体、斜体、删除线、行内代码、链接、自动链接、行内图片；行内先完整识别再递归解析，标签/链接文本/alt 内可有行内代码，代码 span 内不解析图片与链接；
- 相对行内图片与独立图片块重写为 `book-asset` URL（版本取 mtime 与大小）；外链、data URL、`/api/`、绝对路径原样，代码块与代码 span 内不改写，目的地含反引号改写；
- 脚注引用与定义（支持缩进续行）。

链接只接受 `http:`、`https:`、`mailto:`、`#`；图片拒绝脚本协议，允许 HTTP、`/api/`、相对路径、data URL。原始 HTML 按文本显示。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `parseMarkdownBlocks` | `src/shared/markdown.ts:parseMarkdownBlocks` | 块解析 |
| `parseInline` | `src/client/modules/markdown/inline.ts:parseInline` | 行内解析 |
| `rewriteInlineImages` | `src/host/modules/reading/markdown-images.ts:rewriteInlineImages` | 图片重写 |

## 约束与失败行为

不支持数学公式、Mermaid 与完整 CommonMark；围栏内 `#` 不切章，缩进先扣列表容器，顶层 4 空格不是围栏；嵌套列表按缩进。表格/列表 `text` 是条目拼接，偏移与段落不等价。代码 span 覆盖图片起点/目的地时不重写。

## 验收与测试

- 正常：表格、任务/嵌套/有序列表、引用与代码语言正确（`markdown_parser_handles_gfm_blocks`）；Host 章节共用解析器（`host_markdown_blocks_share_gfm_parser`）。
- 边界：更短或不匹配围栏不提前闭合（`markdown_fences_close_only_with_matching_marker_and_length`）；围栏内 `#` 不切章（`markdown_fences_accept_info_strings_in_both_parsers`、`markdown_fence_info_string_keeps_chapter_split`）；4 空格不构成围栏、3 空格可以（`markdown_fence_allows_at_most_three_leading_spaces`）；列表容器内 4 空格围栏是代码（`markdown_fence_inside_list_deducts_container_indent`），其中标题不切章（`markdown_fence_in_list_keeps_chapters`）。
- 正常：块索引与安全行内节点（`markdown_renderer_keeps_safe_inline_nodes_and_block_indexes`）；强调/链接/alt 内行内代码不破坏节点（`client_inline_nests_code_spans_inside_emphasis_links_and_images`）。
- 边界：相对图片重写，外链、data URL、`/api/`、代码段原样（`chapter_keeps_external_and_data_image_blocks`、`image_syntax_inside_code_is_left_alone`）；双反引号 span 内不改写、alt 含反引号仍改写（`inline_code_spans_follow_backtick_runs`）；多反引号 span 是行内代码（`client_inline_code_spans_follow_backtick_runs`）。
- 边界：span 跨目的地不重写、目的地含反引号仍改写（`images_crossing_code_span_boundaries_are_not_rewritten`、`backticked_image_paths_are_still_rewritten`）；章节图片重写与版本（`smoke_markdown_inline_images_are_rewritten_to_book_assets`、`chapter_image_url_uses_content_key`）。
- 边界：320KB 单段不触发参数上限（`large_paragraph_inline_rendering_avoids_argument_limit`）；无闭合反引号近线性（`unclosed_backtick_runs_stay_linear`）；`~~~` 块内 `#` 不切章（`markdown_tilde_fence_keeps_chapter_split`）。
