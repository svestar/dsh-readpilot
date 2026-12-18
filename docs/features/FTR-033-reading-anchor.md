# 阅读位置锚点

- **ID：** FTR-033
- **名称：** 阅读位置锚点
- **状态：** active
- **代码：** `src/client/modules/reader/paging-model.ts`（`AnchorTarget`、`anchorOfFraction`、`fractionOfAnchor`、`pageOfAnchor`）；`src/client/modules/reader/page-geometry.ts`（`readPageGeometry`）；`src/client/modules/reader/use-text-pager.ts`（`useTextPager`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/use-reader-view.ts`（`makeReadingAnchor`、`changeFlow`、`changeSpread`、`changeFontSize`、`openBook`）；`src/client/modules/reader/screen.ts`（`visualForChapter`、`pdfPageFromProgress`）；`src/client/modules/reader/use-reader-sync.ts`（`refreshFromHost`）；`src/host/api.ts`（`saveReadingProgress`）；`src/shared/contracts/library.ts`（`ReadingProgress.chapterFraction`）
- **测试：** `tests/page-anchor.test.ts`；`tests/reader-restore.test.ts`；`tests/paging.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

切换模式、滚动/分页或单/双页前，按渲染器记录锚点：章节 id、章内比例、一次性 token。文本分页按章节字重换成块锚点，测量后投影成页码；后续翻页或窗口变化不跳回。滚动模式用容器或 iframe 滚动比例，EPUB 原版分页用页比例。

字号变化先转章节比例再重排；PDF 原版与重排互切按当前页对应章节或页号恢复，只改渲染。打开、重挂或激活按已存进度还原：`chapterFraction` 恢复章内位置，PDF 原版按页码（扫描版按百分比）；还原完成前不写回章首。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `pageOfAnchor` | `src/client/modules/reader/paging-model.ts:pageOfAnchor` | 块锚点投影页码 |
| `makeReadingAnchor` | `src/client/modules/reader/use-reader-view.ts:makeReadingAnchor` | 从渲染器生成锚点 |
| `openBook` | `src/client/modules/reader/use-reader-view.ts:openBook` | 打开书籍按比例定位 |
| `visualForChapter` | `src/client/modules/reader/screen.ts:visualForChapter` | 按章节与进度重建视觉页 |
| `refreshFromHost` | `src/client/modules/reader/use-reader-sync.ts:refreshFromHost` | 激活时按进度还原位置 |

## 约束与失败行为

- 文本锚点为块级，块内按高度近似，跨页误差不超过半页。
- 原文与译文共享块索引、用 part 区分；`chapterFraction` 不含 part，重开恢复到源块末尾后。
- 译文进度记到源块末尾，不回跳块起点。
- 空块或旧锚点不在几何快照时退回最近前块，不回章首。
- 锚点章节不匹配时忽略；token 只消费一次，resize、字体或图片加载不重复跳转。
- `anchorPage` 仍用于 EPUB 原版视觉分页；文本分页不再用页比例。
- 旧进度按 0–1 章节比例近似恢复；EPUB 原版页比例首页 0、末页 1。
- 无页数或百分比时退回目录项页码；换书或注销后不改视觉页。

## 验收与测试

- 正常：比例与块锚点往返（`fraction_round_trips_block_anchor`）。
- 边界：块边界进入下一块（`fraction_at_block_boundary_moves_to_next_block`）。
- 边界：缺失块退回最近块（`page_of_anchor_falls_back_to_nearest_block`）。
- 边界：译文锚点在源块末尾后（`fraction_of_translation_anchor_is_after_source`）。
- 正常：0/0.5/1 落到首/中/末页（`anchor_page_restores_fraction`）。
- 正常：进度保存章内比例并恢复（`progress_percent_persists`）。
- 正常：重挂按进度还原：扫描版百分比、PDF 章节、文本/EPUB 视觉（`scan_pdf_remount_restores_saved_page`、`pdf_remount_restores_saved_chapter_page`、`text_and_epub_remount_keep_chapter_visual`）。
- 正常：面板激活还原 PDF 页码，无页数保持章节页（`reader_sync_restores_pdf_page_from_host_progress`、`reader_sync_keeps_chapter_page_without_page_count`）。
- 正常：滚动进度与切章复位（`scroll_mode_reading_progress_tracks_scroll_fraction`、`scroll_mode_chapter_switch_resets_content_scroll`）。
- 正常：EPUB 页比例保存恢复与滚动（`epub_paged_progress_saves_last_page_as_full_fraction`、`epub_scroll_progress_uses_iframe_scroll_fraction`）。
- 正常：PDF 重排锚点取文本比例（`pdf_reflow_anchor_uses_text_pager_fraction`）。
