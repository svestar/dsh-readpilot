# 文本阅读

- **ID：** FTR-002
- **名称：** 文本阅读
- **状态：** active
- **代码：** `src/host/modules/reading/formats.ts`（`parseBook`、`parseBookAsync`、`splitChapters`、`decodeText`）；`src/host/modules/reading/open.ts`（`createReadingOpen`）；`src/host/api.ts`（`bookAsset`）；`src/host/modules/reading/media.ts`（`book-asset` 路由）；`src/client/modules/markdown/render.ts`（`renderBlocks`）；`src/host/modules/reading/assets.ts`（`bookAsset`）；`src/shared/markdown.ts`（`parseMarkdownBlocks`）
- **测试：** `tests/formats.test.ts`；`tests/markdown.test.ts`；`tests/paging.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

打开 txt/md 时，Host 读取文件、按 BOM 或 UTF-8/GB18030/Big5 解码，规范化空行后切分章节。txt 以“第 N 章/节/回/卷/篇”、`Chapter N` 行为章节边界，无边界时按约 6000 字在段落边界切分；md 以一级、二级标题分章，从 frontmatter 读取 `title` 与 `author`（缺失时用文件名，不把一级标题当作书名）；阅读页与工具统一使用书库标题。每章转换为 `p`、`h`、`quote`、`code`、`li`、`table`、`footnote`、`hr`、`image` 块并记录字数；md 的独占一行图片 `![alt](path)` 生成 image 块，相对路径由 `book-asset` 提供并限制在书库内。EPUB/PDF 由 `parseBookAsync` 分派（见 FTR-006/007）。解析结果缓存在 `$DSH_HOME/dsh-readpilot/cache/<bookId>.json`，命中要求解析器版本、`mtimeMs` 与 `size` 一致。txt/md 默认分页（首次单页），也可滚动；分页布局、单/双页与滚轮翻页见 [FTR-019](FTR-019-paged-reading.md)。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `parseBook` | `src/host/modules/reading/formats.ts:parseBook` | 同步解析 txt/md，生成块与字数 |
| `parseBookAsync` | `src/host/modules/reading/formats.ts:parseBookAsync` | 按格式分派 txt/md/epub/pdf |
| `splitChapters` | `src/host/modules/reading/formats.ts:splitChapters` | 按标题或长度切分章节 |
| `parseMarkdownBlocks` | `src/shared/markdown.ts:parseMarkdownBlocks` | 共享 Markdown 顶层块解析 |
| `createReadingOpen` | `src/host/modules/reading/open.ts:createReadingOpen` | 合并元数据、TOC、进度与正文 |
| `decodeText` | `src/host/modules/reading/formats.ts:decodeText` | BOM 与多编码解码 |
| `bookAsset` | `src/host/modules/reading/assets.ts:bookAsset` | 读取书库图片并限制路径与大小 |
| `renderBlocks` | `src/client/modules/markdown/render.ts:renderBlocks` | 渲染 image 块与图注 |

## 约束与失败行为

同步 `parseBook` 只接受 txt/md；EPUB/PDF 走 `parseBookAsync`，失败行为见 FTR-006/007。单文件超过 100 MB 返回 `book-too-large`。纯文本按段落保留换行，md 支持标题、列表、引用、代码、表格、脚注、链接与行内/独占一行图片；数学公式不做特殊渲染。图片限 png/jpg/jpeg/gif/webp/avif/svg，单张 ≤20 MB，越界或书库外路径返回错误；图片加载后重测分页。文本解码严格判定，不回退宽松 UTF-8；细节见 [FTR-015](FTR-015-text-encoding.md)。

## 验收与测试

- 正常：中文 txt 的“第一章”“第二章”被切成独立章节，章节前的内容归入“前言”（`split_chinese_chapters`）。
- 正常：md frontmatter 的标题与作者被读出，列表项生成 `li` 块（`parse_markdown_metadata`）。
- 正常：无 frontmatter 时书名取文件名而非首个一级标题（`parse_markdown_uses_filename_title`）。
- 边界：GB18030 编码的中文能正确解码（`decode_legacy_chinese`）。
- 正常：md 的独占一行图片生成 image 块，路径与 alt 保留（`parse_markdown_image_block`）。
- 正常：书库图片经 book-asset 返回正确类型，章节 image 块改写为接口 URL；越界路径被拒绝（`book_assets_serve_library_images_and_rewrite_chapter_urls`）。
- 边界：打开与书内搜索使用书库标题，不被解析器元数据覆盖（`open_and_search_use_library_title`）。
- 正常：md 表格、脚注与行内图片由共享解析器/渲染器处理（`markdown_parser_handles_gfm_blocks`、`relative_inline_images_are_rewritten`）。
- 正常：txt/md 首次打开默认分页、单页（`reading_preferences_default_single_paged`）。
