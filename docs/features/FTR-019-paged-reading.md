# 分页阅读

- **ID：** FTR-019
- **名称：** 分页阅读
- **状态：** active
- **代码：** `src/client/modules/reader/paging.ts`（`measurePageMetrics`、`chapterFractionPercent`）；`src/client/modules/reader/paging-model.ts`（`pageOfAnchor`、`anchorAtPage`、`turnTarget`）；`src/client/modules/reader/page-geometry.ts`（`readPageGeometry`）；`src/client/modules/reader/use-text-pager.ts`（`useTextPager`）；`src/client/modules/reader/use-epub-paging.ts`（`useEpubPaging`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/ReaderPanelView.ts`
- **测试：** `tests/page-anchor.test.ts`；`tests/page-geometry.test.ts`；`tests/paging.test.ts`；`tests/epub-paging.test.ts`；`tests/epub-progress-measure.test.ts`；`tests/reader-restore.test.ts`；`tests/client-assembly.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

PDF 分页，EPUB/txt/md 沿用模式/单双页（[FTR-074](FTR-074-reading-mode.md)）。

可重排多栏；锚点记章节/块/比例/章首末并投影页码。同章翻页±1，末页进下章首，首页退上章末；章末锚点随译文翻页。

文本/EPUB 章内页/百分比（EPUB 首页 0、末页 1，已测单页即章末，未测为 0）；PDF 原版/重排页。百分比按字重，页内取块锚点；EPUB 测量/页码按 `bookId` 隔离，同章节/href 换书重置。

## 接口与代码映射

|入口/符号|位置|职责|
|---|---|---|
|`measurePageMetrics`|`src/client/modules/reader/paging.ts:measurePageMetrics`|度量|
|`chapterFractionPercent`|`src/client/modules/reader/paging.ts:chapterFractionPercent`|百分比|
|`pageOfAnchor`|`src/client/modules/reader/paging-model.ts:pageOfAnchor`|投影|
|`turnTarget`|`src/client/modules/reader/paging-model.ts:turnTarget`|跨章|
|`readPageGeometry`|`src/client/modules/reader/page-geometry.ts:readPageGeometry`|几何|
|`useTextPager`|`src/client/modules/reader/use-text-pager.ts:useTextPager`|翻页|

## 约束与失败行为

- 视口/字号/布局/图片/译文变化按锚点换页；布局暂停恢复；翻页输入不按旧页数跨章。
- 锚点块内按高度恢复，误差半页；空块/旧锚点退最近；译文/原文共享块缺失回源。
- 双页页码 `floor(栏索引/2)`；奇数栏末页取起始栏并扣尾栏。
- EPUB 跨章失败校验，旧请求不覆盖新章。
- 进度存 `chapterFraction`（0–1），已测单页 1，未测 EPUB 不写；译文开关不改值。
- 布局签名含章节/版式；视觉页不受锚点影响，文本分页用块锚点。

## 验收与测试

- 跨章/布局/双页/几何：（`turn_crosses_to_next_chapter_start`）、（`turn_crosses_to_previous_chapter_end`）、（`epub_chapter_turn_failure_ignores_stale_request`）、（`chapter_end_survives_layout_growth`）、（`pager_layout_signature_distinguishes_chapters_and_layouts`）、（`double_page_maps_both_columns_to_same_page`）、（`double_last_page_scrolls_to_its_start_column`）、（`epub_double_last_page_uses_start_column`）、（`read_page_geometry_merges_translation_fragments`）、（`read_page_geometry_round_trips_translation_page`）、（`visible_translation_fragment_maps_to_source_block`）、（`visible_blocks_empty_when_nothing_intersects`）。
- 百分比/EPUB：（`chapter_fraction_percent_uses_content_fraction`）、（`chapter_fraction_percent_weights_chapters_and_fractions`）、（`progress_percent_persists`）、（`scroll_fraction_maps_scroll_range`）、（`epub_page_fraction_round_trips_pages`）、（`epub_paged_last_page_percent_matches_saved_fraction`）、（`single_page_chapter_fraction_counts_as_chapter_end`）、（`epub_single_page_last_chapter_reaches_book_end`）、（`epub_unmeasured_no_progress`）、（`epub_paging_measured_resets`）、（`epub_paging_book_switch_resets_measurement`）。
