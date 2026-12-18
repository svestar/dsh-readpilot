# 阅读位置锚点

- **ID：** FTR-033
- **名称：** 阅读位置锚点
- **状态：** active
- **代码：** `src/client/modules/reader/paging-model.ts`（`AnchorTarget`、`anchorOfFraction`、`fractionOfAnchor`、`pageOfAnchor`）；`src/client/modules/reader/page-geometry.ts`（`readPageGeometry`）；`src/client/modules/reader/use-text-pager.ts`（`useTextPager`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/use-reader-view.ts`（`makeReadingAnchor`、`changeFlow`、`changeSpread`、`changeFontSize`、`openBook`）；`src/client/modules/reader/screen.ts`（`visualForChapter`、`pdfPageFromProgress`）；`src/client/modules/reader/use-reader-sync.ts`（`refreshFromHost`）；`src/host/api.ts`（`saveReadingProgress`）；`src/shared/contracts/library.ts`（`ReadingProgress.chapterFraction`）
- **测试：** `tests/page-anchor.test.ts`；`tests/reader-restore.test.ts`；`tests/paging.test.ts`；`tests/epub-progress-measure.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

切模式/滚动/分页/单双页记锚点（章节、比例、token）。文本分页按字重投影块锚点，翻页/窗口变化不跳回；滚动用容器/iframe 比例，EPUB 原版用已测量比例，未测量按章首 0。

字号变化转比例重排；PDF 原版/重排互切按页/章节恢复，只改渲染。打开/重挂/激活按进度还原：`chapterFraction` 恢复章内位置，PDF 原版按页码（扫描版按百分比）；还原前不写回章首。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `pageOfAnchor` | `src/client/modules/reader/paging-model.ts:pageOfAnchor` | 投影 |
| `makeReadingAnchor` | `src/client/modules/reader/use-reader-view.ts:makeReadingAnchor` | 生成 |
| `visualForChapter` | `src/client/modules/reader/screen.ts:visualForChapter` | 视觉页 |
| `refreshFromHost` | `src/client/modules/reader/use-reader-sync.ts:refreshFromHost` | 还原 |

## 约束与失败行为

- 文本锚点块级，块内按高度，误差≤半页。
- 原文/译文共享块索引（part）；`chapterFraction` 不含 part，重开落源末。
- 译文进度记源块末不回跳。
- 空块/旧锚点无快照退最近块，不回章首。
- 章节不匹配忽略；token 消费一次，布局/字体/图片变不重跳。
- `anchorPage` 用于 EPUB 原版分页，文本分页不用比例；滚动节流、停止落定；尺寸变化经 rAF 合并重算。
- 旧进度按 0–1 近似；EPUB 页比例首页 0、末页 1（测量单页 1，未测 0）。
- 无页数/百分比退回目录首项；换书/注销不改视觉页。

## 验收与测试

- 块锚点往返（`fraction_round_trips_block_anchor`）。
- 块边界进下块（`fraction_at_block_boundary_moves_to_next_block`）。
- 缺失块退回最近（`page_of_anchor_falls_back_to_nearest_block`）。
- 译文锚点源块末（`fraction_of_translation_anchor_is_after_source`）。
- 0/0.5/1 落首中末页（`anchor_page_restores_fraction`）。
- 进度保存比例（`progress_percent_persists`）。
- 重挂还原各格式（`scan_pdf_remount_restores_saved_page`、`pdf_remount_restores_saved_chapter_page`、`text_and_epub_remount_keep_chapter_visual`）。
- 激活还原 PDF 页码（`reader_sync_restores_pdf_page_from_host_progress`、`reader_sync_keeps_chapter_page_without_page_count`）。
- 滚动进度、尺寸刷新、节流（`scroll_mode_reading_progress_tracks_scroll_fraction`、`scroll_fraction_skips_unchanged_state_writes`、`scroll_progress_refreshes_when_scroll_height_changes`、`scroll_fraction_throttles_continuous_scroll_writes`、`scroll_mode_chapter_switch_resets_content_scroll`）。
- EPUB 比例恢复/滚动（`epub_paged_progress_saves_last_page_as_full_fraction`、`epub_scroll_progress_uses_iframe_scroll_fraction`）。
- PDF 重排取文本比例（`pdf_reflow_anchor_uses_text_pager_fraction`）。
- EPUB 未测量落章首，已测量单页落末页（`epub_unmeasured_anchor_starts_chapter`）。
