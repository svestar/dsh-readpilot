# 文本阅读

- **ID：** FTR-002
- **名称：** 文本阅读
- **状态：** active
- **代码：** `src/host/modules/reading/formats.ts`（`parseBook`、`parseBookAsync`、`splitChapters`、`decodeText`）；`src/host/modules/reading/open.ts`（`createReadingOpen`）；`src/host/modules/reading/media.ts`（`book-asset` 路由）；`src/client/modules/markdown/render.ts`（`renderBlocks`）；`src/host/modules/reading/assets.ts`（`bookAsset`）；`src/shared/markdown.ts`（`parseMarkdownBlocks`）；`src/client/modules/reader/use-reader-view.ts`（`selectChapter`、`openBook`）
- **测试：** `tests/formats.test.ts`；`tests/markdown.test.ts`；`tests/markdown-images.test.ts`；`tests/paging.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/client-request-races.test.ts`

## 行为

打开 txt/md 时按 BOM 或 UTF-8/GB18030/Big5 解码，规范化空行后切分章节。txt 以“第 N 章/节/回/卷/篇”、`Chapter N` 为边界，无边界按约 6000 字切分；md 用一级、二级标题分章，frontmatter 提供 `title` 与 `author`（缺失用文件名）。每章转为 `p`、`h`、`quote`、`code`、`li`、`table`、`footnote`、`hr`、`image` 块并记字数；md 独占一行图片生成 image 块，相对路径解码后由 `book-asset` 限制在书库内。EPUB/PDF 走 `parseBookAsync`（FTR-006/007），缓存到 `cache/<bookId>.json`，命中要求解析器版本、`mtimeMs` 与 `size` 一致。txt/md 默认分页也可滚动（[FTR-019](FTR-019-paged-reading.md)）。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `parseBook` | `src/host/modules/reading/formats.ts:parseBook` | 同步解析 txt/md |
| `parseBookAsync` | `src/host/modules/reading/formats.ts:parseBookAsync` | 按格式分派 txt/md/epub/pdf |
| `splitChapters` | `src/host/modules/reading/formats.ts:splitChapters` | 按标题或长度切分章节 |
| `parseMarkdownBlocks` | `src/shared/markdown.ts:parseMarkdownBlocks` | 共享 Markdown 顶层块解析 |
| `createReadingOpen` | `src/host/modules/reading/open.ts:createReadingOpen` | 合并元数据、TOC、进度与正文 |
| `decodeText` | `src/host/modules/reading/formats.ts:decodeText` | BOM 与多编码解码 |
| `bookAsset` | `src/host/modules/reading/assets.ts:bookAsset` | 解码路径后读取书库图片，限制路径与大小 |

## 约束与失败行为

同步 `parseBook` 只接受 txt/md。单文件超过 100 MB 返回 `book-too-large`。纯文本保留段落换行，md 支持 [FTR-050](FTR-050-markdown.md) 列出的块与行内语法。图片限 png/jpg/jpeg/gif/webp/avif/svg，单张 ≤20 MB，越界或书库外路径报错；加载后重测分页。文本解码严格判定，不回退宽松 UTF-8（见 [FTR-015](FTR-015-text-encoding.md)）。

## 验收与测试

- 章节与元数据：中文 txt 章节边界与前言（`split_chinese_chapters`）、md frontmatter 标题作者与 `li` 块（`parse_markdown_metadata`）、无 frontmatter 用文件名（`parse_markdown_uses_filename_title`）、GB18030 解码（`decode_legacy_chinese`）。
- Markdown 与图片：独占一行图片生成 image 块（`parse_markdown_image_block`）、book-asset 解码编码路径并拒绝越界（`book_asset_decodes_percent_encoded_image_paths`）、章节图片 URL 版本随图片改动更新（`chapter_image_url_tracks_image_changes`）、`book/` 子目录引用库内 `../images` 同样取图片版本而越界回退书指纹（`nested_book_references_library_images_by_image_version`）、表格/脚注/行内图片走共享解析器（`markdown_parser_handles_gfm_blocks`、`relative_inline_images_are_rewritten`）、书库标题优先（`open_and_search_use_library_title`）、txt/md 默认分页单页（`reading_preferences_default_single_paged`）。
- 并发打开只提交最新的 `open`，离开阅读器后迟到响应被丢弃且不写全局当前屏缓存（`reader_latest_open_wins`、`reader_open_after_back_to_library_is_discarded`、`reader_unmounted_open_is_discarded`）。
