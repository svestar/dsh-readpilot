# Markdown 语法

- **ID：** FTR-050
- **名称：** Markdown 语法
- **状态：** active
- **代码：** `src/shared/markdown.ts`（`parseMarkdownBlocks`）；`src/shared/markdown-fence.ts`（`matchFenceOpen`、`isFenceClose`）；`src/host/modules/reading/formats.ts`（`parseBlocks`、`splitMarkdownChapters`）；`src/client/modules/markdown/render.ts`（`inline`、`renderBlocks`）；`src/host/modules/reading/open.ts`（`imageAssetUrl`）；`src/host/modules/reading/markdown-images.ts`（`isRelativeImageSrc`、`rewriteInlineImages`）
- **测试：** `tests/markdown.test.ts`；`tests/markdown-images.test.ts`；`tests/formats.test.ts`；`tests/smoke.test.ts`；`tests/api-reading.test.ts`

## 行为

块模型与架构取舍见 [ADR-023](../decisions/ADR-023-markdown-blocks.md)。

Markdown 文件与聊天/长笔记共用 `parseMarkdownBlocks`。阅读章节由 Host 把解析结果转成 `TextBlock`，客户端以 `data-block-index` 渲染，分页、搜索和批注锚点仍按块工作。

支持：

- 1–6 级标题、setext 标题、段落、分隔线；
- 有序/无序列表、任务列表、按缩进呈现的嵌套列表；
- 引用（连续行合并）；
- 围栏代码块与语言标记：3 个以上同字符（反引号或 `~`）开启，info string 任意文本、首词作语言（反引号围栏的 info string 不含反引号）；闭合行同字符且不短于开启长度；
- 管道表格；
- 粗体、斜体、删除线、行内代码、链接、自动链接、行内图片；
- 独立图片块与相对行内图片由 Host 重写为 `book-asset` URL，版本取图片自身 `mtimeMs` 与大小，读不到时回退书 `contentKey`；外链、data URL、`/api/` 与绝对路径保持原样，代码块与按反引号长度配对的代码 span 内不改写；
- 脚注引用与定义（支持缩进续行）。

链接只接受 `http:`、`https:`、`mailto:`、`#` 锚点；图片拒绝脚本协议，允许 HTTP、`/api/`、相对路径和图片 data URL。原始 HTML 不执行，按文本显示。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `parseMarkdownBlocks` | `src/shared/markdown.ts:parseMarkdownBlocks` | 共享顶层块解析器 |
| `matchFenceOpen` | `src/shared/markdown-fence.ts:matchFenceOpen` | 开启围栏与 info string |
| `renderBlocks` | `src/client/modules/markdown/render.ts:renderBlocks` | 块渲染与 `data-block-index` |
| `rewriteInlineImages` | `src/host/modules/reading/markdown-images.ts:rewriteInlineImages` | 跳代码 span 重写相对行内图片 |

## 约束与失败行为

不执行原始 HTML，不支持数学公式、Mermaid 和完整 CommonMark 边界；围栏按上列规则开闭，围栏内的 `#` 不参与章节切分；嵌套列表以缩进展示而非嵌套 DOM。表格/列表的 `text` 是单元格/条目拼接，块内字符偏移与旧版纯段落不等价。行内图片的相对路径由 Host 改写；外链仍按安全协议校验。表格与列表会改变块边界，旧批注优先按引文回退定位。

## 验收与测试

- 正常路径：表格、任务列表、嵌套/有序列表、引用和代码语言被正确解析（`markdown_parser_handles_gfm_blocks`）。
- 正常路径：Host 的 Markdown 章节使用同一解析器（`host_markdown_blocks_share_gfm_parser`）。
- 边界：反引号块中的 `~~~` 或更短围栏不会提前闭合（`markdown_fences_close_only_with_matching_marker_and_length`）；带 info string 的围栏内 `#` 不产生标题/章节，闭合后正常（`markdown_fences_accept_info_strings_in_both_parsers`、`markdown_fence_info_string_keeps_chapter_split`）。
- 正常路径：渲染保留块索引，支持删除线、自动链接和安全图片（`markdown_renderer_keeps_safe_inline_nodes_and_block_indexes`）。
- 正常路径：相对行内图片被改写，外链保留（`relative_inline_images_are_rewritten`）。
- 正常路径：外链、data URL 与 `/api/` 图片块保持原样，只有书内相对图片重写为 book-asset（`chapter_keeps_external_and_data_image_blocks`）。
- 边界：代码块与行内代码中的图片语法保持原样，普通段落仍重写（`image_syntax_inside_code_is_left_alone`）；行内代码按反引号长度配对，双反引号 span 内的图片不改写，alt 含反引号的图片仍改写（`inline_code_spans_follow_backtick_runs`）。
- 边界：`~~~` 代码块中的 `#` 不产生伪章节，围栏外标题仍正常切分（`markdown_tilde_fence_keeps_chapter_split`）。
- 正常路径：章节中的相对行内图片重写为 book-asset（`smoke_markdown_inline_images_are_rewritten_to_book_assets`）。
- 正常路径：图片文件缺失时回退书内容指纹版本（`chapter_image_url_uses_content_key`）。
