# 分页阅读

- **ID：** FTR-019
- **名称：** 分页阅读
- **状态：** active
- **代码：** `src/client/modules/reader/paging.ts`；`src/client/modules/reader/paging-model.ts`；`src/client/modules/reader/page-geometry.ts`；`src/client/modules/reader/use-text-pager.ts`；`src/client/modules/reader/use-epub-paging.ts`；`src/client/modules/reader/use-visual.ts`；`src/client/modules/reader/ReaderPanelView.ts`
- **测试：** `tests/page-anchor.test.ts`；`tests/page-geometry.test.ts`；`tests/paging.test.ts`；`tests/epub-paging.test.ts`；`tests/epub-progress-measure.test.ts`；`tests/reader-restore.test.ts`；`tests/progress-precision.test.ts`；`tests/pdf-book-switch.test.ts`；`tests/client-assembly.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

PDF 分页，EPUB/txt/md 沿用模式/单双页（[FTR-074](FTR-074-reading-mode.md)）。可重排；锚记章节/块/比例/章首末投影页码。同章±1，末页进下章首，首页退上章末；章末锚随译文翻页。文本/EPUB 章内页/比例（EPUB 首页0、末页1，已测单页即章末，未测0）；PDF 原版/重排页。按字百分比，页内取块锚；EPUB 测量/页码按 `bookId` 隔离，同章节/href 换书重置。PDF 切书清旧页数，未到页数跳页不截，到达按实际校正；恢复跳过仅首次，导航清除。

## 接口与代码映射

|入口/符号|位置|职责|
|---|---|---|
|`chapterFractionPercent`|`src/client/modules/reader/paging.ts:chapterFractionPercent`|百分比|
|`pageOfAnchor`|`src/client/modules/reader/paging-model.ts:pageOfAnchor`|投影|
|`turnTarget`|`src/client/modules/reader/paging-model.ts:turnTarget`|跨章|
|`useTextPager`|`src/client/modules/reader/use-text-pager.ts:useTextPager`|翻页|

## 约束与失败行为

- 视口/字号/布局/图片/译文变按锚重排；暂停恢复；翻页不按旧页跨章。
- 块内按高度恢复，误差半页；空/旧锚退最近；译文/原文块缺失回源。
- 双页页码 `floor(栏索引/2)`；奇数栏末取起始栏扣尾栏。
- EPUB 跨章失败校验，旧请求不覆盖。
- 进度存 `chapterFraction`（0–1），已测单页1，未测 EPUB 不写；PDF 页数未就绪不写，percent 保精度；译文不改。
- 布局签名含章节/版式；视觉页不受锚点影响，文本用块锚。

## 验收与测试

- （`turn_crosses_to_next_chapter_start`）、（`turn_crosses_to_previous_chapter_end`）、（`epub_chapter_turn_failure_ignores_stale_request`）、（`chapter_end_survives_layout_growth`）、（`pager_layout_signature_distinguishes_chapters_and_layouts`）、（`double_page_maps_both_columns_to_same_page`）、（`double_last_page_scrolls_to_its_start_column`）、（`epub_double_last_page_uses_start_column`）、（`read_page_geometry_merges_translation_fragments`）、（`read_page_geometry_round_trips_translation_page`）、（`visible_translation_fragment_maps_to_source_block`）、（`visible_blocks_empty_when_nothing_intersects`）。
- （`chapter_fraction_percent_uses_content_fraction`）、（`chapter_fraction_percent_weights_chapters_and_fractions`）、（`progress_percent_persists`）、（`pdf_progress_percent_roundtrips_large_page_count`）、（`reader_pdf_progress_percent_roundtrips_large_page_count`）、（`scroll_fraction_maps_scroll_range`）、（`epub_page_fraction_round_trips_pages`）、（`epub_paged_last_page_percent_matches_saved_fraction`）、（`single_page_chapter_fraction_counts_as_chapter_end`）、（`epub_single_page_last_chapter_reaches_book_end`）、（`epub_unmeasured_no_progress`）、（`epub_paging_measured_resets`）、（`epub_paging_book_switch_resets_measurement`）、（`sidebar_progress_waits`）、（`reader_progress_waits`）。
- （`pdf_switch_clears_old_count`）、（`progress_navigation_clears_skip`）、（`restore_skip_pdf`）。
