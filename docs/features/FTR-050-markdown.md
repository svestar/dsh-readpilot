# Markdown 语法

- **ID：** FTR-050
- **名称：** Markdown 语法
- **状态：** active
- **代码：** `src/shared/markdown.ts`（`parseMarkdownBlocks`、`parseMarkdownWithFences`）；`src/shared/markdown-fence.ts`（`matchFenceOpen`、`isFenceClose`）；`src/shared/code-span.ts`（`codeSpanRanges`、`codeSpanAt`）；`src/host/modules/reading/formats.ts`（`parseBlocks`、`splitMarkdownChapters`）；`src/client/modules/markdown/inline.ts`（`inline`、`parseInline`）；`src/client/modules/markdown/render.ts`（`renderBlocks`）；`src/host/modules/reading/markdown-images.ts`（`rewriteInlineImages`）
- **测试：** `tests/markdown.test.ts`；`tests/markdown-images.test.ts`；`tests/formats.test.ts`；`tests/smoke.test.ts`；`tests/api-reading.test.ts`

## 行为

块模型见 [ADR-023](../decisions/ADR-023-markdown-blocks.md)，按 `data-block-index` 渲染：

- 标题（1–6 级与 setext）、段落、分隔线、引用、列表（有序/无序/任务/嵌套）与管道表格；
- 围栏代码块：3 个以上同字符（反引号或 `~`）开启，相对列表容器前导空白 ≤3 空格，info 首词作语言；闭合行同字符且不短于开启；
- 行内：粗体、斜体、删除线、行内代码、链接、自动链接、图片；标签/alt 内可有行内代码，代码 span 内不解析图片与链接；
- 图片重写为 `book-asset` URL（版本取 mtime 与大小）；外链、data URL、`/api/`、绝对路径与代码内原样；
- 脚注引用与定义（支持缩进续行）。

链接仅接受 `http:`、`https:`、`mailto:`、`#`；图片允许 HTTP、`/api/`、相对路径与 data URL。原始 HTML 按文本显示。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `parseMarkdownBlocks` | `src/shared/markdown.ts:parseMarkdownBlocks` | 块解析 |

## 约束与失败行为

不支持数学公式、Mermaid 与完整 CommonMark。围栏与列表容器状态随块解析一次遍历推进：表格、脚注消费行不开围栏，容器只由列表项建立、遇更小缩进退出；围栏内 `#` 不切章，顶层 4 空格不是围栏。表格/列表 `text` 是拼接条目，偏移与段落不同。

## 验收与测试

- 正常：表格、任务/嵌套/有序列表、引用与代码语言（`markdown_parser_handles_gfm_blocks`）；Host 共用（`host_markdown_blocks_share_gfm_parser`）。
- 边界：不匹配围栏不提前闭合（`markdown_fences_close_only_with_matching_marker_and_length`）；围栏内 `#` 不切章（`markdown_fences_accept_info_strings_in_both_parsers`、`markdown_fence_info_string_keeps_chapter_split`）；4 空格不是围栏、3 空格可以（`markdown_fence_allows_at_most_three_leading_spaces`）；列表内 4 空格围栏是代码且标题不切章（`markdown_fence_inside_list_deducts_container_indent`、`markdown_fence_in_list_keeps_chapters`）。
- 边界：表格、脚注消费行不开启围栏（`table_rows_never_open_fences`、`footnote_lines_never_open_fences`）；浅缩进段落退出容器、列表样表头不误判（`shallow_paragraph_leaves_container`、`list_style_table_header_keeps_chapters`）；围栏标记与块解析同源（`fence_lines_come_from_block_pass`）。
- 正常：块索引与行内节点（`markdown_renderer_keeps_safe_inline_nodes_and_block_indexes`）；强调/链接/alt 内行内代码（`client_inline_nests_code_spans_inside_emphasis_links_and_images`）。
- 边界：相对图片重写，外链、data URL、`/api/`、代码段原样（`chapter_keeps_external_and_data_image_blocks`、`image_syntax_inside_code_is_left_alone`）；双反引号 span 与含反引号 alt 仍改写（`inline_code_spans_follow_backtick_runs`）；多反引号 span 是行内代码（`client_inline_code_spans_follow_backtick_runs`）。
- 边界：span 跨目的地不重写、目的地含反引号仍改写（`images_crossing_code_span_boundaries_are_not_rewritten`、`backticked_image_paths_are_still_rewritten`）；章节图片重写与版本（`smoke_markdown_inline_images_are_rewritten_to_book_assets`、`chapter_image_url_uses_content_key`）。
- 边界：320KB 单段不触发参数上限（`large_paragraph_inline_rendering_avoids_argument_limit`）；无闭合反引号近线性（`unclosed_backtick_runs_stay_linear`）；`~~~` 块内 `#` 不切章（`markdown_tilde_fence_keeps_chapter_split`）。
