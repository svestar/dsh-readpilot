# 阅读位置锚点

- **ID：** FTR-033
- **名称：** 阅读位置锚点
- **状态：** active
- **代码：** `src/client/modules/reader/paging-model.ts`（`AnchorTarget`、`anchorOfFraction`、`fractionOfAnchor`、`pageOfAnchor`）；`src/client/modules/reader/page-geometry.ts`（`readPageGeometry`）；`src/client/modules/reader/use-text-pager.ts`（`useTextPager`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/use-reader-view.ts`（`makeReadingAnchor`）；`src/client/modules/reader/screen.ts`（`visualForChapter`、`pdfPageFromProgress`）；`src/client/modules/reader/use-reader-sync.ts`（`refreshFromHost`）；`src/host/api.ts`（`saveReadingProgress`）；`src/shared/contracts/library.ts`（`ReadingProgress.chapterFraction`）
- **测试：** `tests/page-anchor.test.ts`；`tests/reader-restore.test.ts`；`tests/progress-sync.test.ts`；`tests/paging.test.ts`；`tests/epub-progress-measure.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/data-corruption.test.ts`

## 行为

记锚点（章节、比例、token）：切模式/滚动/分页/单双页；文本按字重投影块锚点，翻页/窗口变化不跳回；滚动用容器/iframe 比例，EPUB 原版按已测量比例，未测量落章首。

字号变化转比例重排；PDF 原版/重排互切按页/章恢复。打开/重挂/激活按进度还原：`chapterFraction` 定章内，PDF 原版按页。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `pageOfAnchor` | `src/client/modules/reader/paging-model.ts:pageOfAnchor` | 投影 |
| `makeReadingAnchor` | `src/client/modules/reader/use-reader-view.ts:makeReadingAnchor` | 生成 |
| `visualForChapter` | `src/client/modules/reader/screen.ts:visualForChapter` | 视觉页 |
| `refreshFromHost` | `src/client/modules/reader/use-reader-sync.ts:refreshFromHost` | 还原 |

## 约束与失败行为

- 文本锚点块级，块内按高度，误差≤半页。
- 原文/译文共享块索引；`chapterFraction` 不含 part，重开落源末。
- 译文进度记源块末不回跳。
- 空块/旧锚点退最近块。
- 章节不匹配忽略；token 单次消费，布局/字体/图片变不重跳。
- `anchorPage` 仅 EPUB 原版；滚动节流、停止落定；尺寸变化经 rAF 重算。
- 旧进度按 0–1；EPUB 页比例首页 0、末页 1。
- 无页数/百分比退回目录首项；换书/注销不改视觉页。
- 激活刷新仅对发起屏生效，等待期间换书/换章/屏幕更新丢弃迟到响应。

## 验收与测试

- 锚点（`fraction_round_trips_block_anchor`）（`fraction_at_block_boundary_moves_to_next_block`）（`page_of_anchor_falls_back_to_nearest_block`）（`fraction_of_translation_anchor_is_after_source`）（`anchor_page_restores_fraction`）（`progress_percent_persists`）（`progress_corrupt_file_rejects_save_and_keeps_bytes`）。
- 还原（`scan_pdf_remount_restores_saved_page`）（`pdf_remount_restores_saved_chapter_page`）（`text_and_epub_remount_keep_chapter_visual`）（`reader_sync_restores_pdf_page_from_host_progress`）（`reader_sync_keeps_chapter_page_without_page_count`）（`activation_refresh_after_opening_book_uses_current_screen`）（`late_state_does_not_revert_same_book_navigation`）。
- 滚动（`scroll_mode_reading_progress_tracks_scroll_fraction`）（`scroll_fraction_skips_unchanged_state_writes`）（`scroll_progress_refreshes_when_scroll_height_changes`）（`scroll_fraction_throttles_continuous_scroll_writes`）（`scroll_mode_chapter_switch_resets_content_scroll`）（`epub_paged_progress_saves_last_page_as_full_fraction`）（`epub_scroll_progress_uses_iframe_scroll_fraction`）（`pdf_reflow_anchor_uses_text_pager_fraction`）（`epub_unmeasured_anchor_starts_chapter`）。
