# 分页阅读

- **ID：** FTR-019
- **名称：** 分页阅读
- **状态：** active
- **代码：** `src/client/modules/reader/paging.ts`（`measurePageMetrics`、`chapterFractionPercent`）；`src/client/modules/reader/paging-model.ts`（`pageOfAnchor`、`anchorAtPage`、`turnTarget`）；`src/client/modules/reader/page-geometry.ts`（`readPageGeometry`）；`src/client/modules/reader/use-text-pager.ts`（`useTextPager`）；`src/client/modules/reader/use-epub-paging.ts`（`useEpubPaging`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/ReaderPanelView.ts`
- **测试：** `tests/page-anchor.test.ts`；`tests/page-geometry.test.ts`；`tests/paging.test.ts`；`tests/epub-paging.test.ts`；`tests/epub-progress-measure.test.ts`；`tests/reader-restore.test.ts`；`tests/client-assembly.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

按格式选视图：PDF 分页，EPUB/txt/md 沿用模式/单双页（[FTR-074](FTR-074-reading-mode.md)）。

可重排正文多栏，锚点记内容（章节/块/比例/章首末），页码投影。同章翻页±1；末页进下章首，首页退上章末；章末锚点译文到达后随布局到翻页；译文片段参与块几何，仅译文页。

位置：文本/EPUB 章内页/百分比（EPUB 页比例，首页 0、末页 1，已测量单页即章末，未测量按 0）；PDF 原版页/总页、重排页。百分比按字数加权，页内取块锚点。

## 接口与代码映射

|入口/符号|位置|职责|
|---|---|---|
|`measurePageMetrics`|`src/client/modules/reader/paging.ts:measurePageMetrics`|度量|
|`chapterFractionPercent`|`src/client/modules/reader/paging.ts:chapterFractionPercent`|百分比|
|`pageOfAnchor` / `anchorAtPage`|`src/client/modules/reader/paging-model.ts:pageOfAnchor`|投影|
|`turnTarget`|`src/client/modules/reader/paging-model.ts:turnTarget`|跨章|
|`readPageGeometry`|`src/client/modules/reader/page-geometry.ts:readPageGeometry`|几何|
|`useTextPager`|`src/client/modules/reader/use-text-pager.ts:useTextPager`|翻页|

## 约束与失败行为

- 视口/字号/布局/图片/译文变化按锚点换页；布局变暂停后恢复；翻页输入不按旧页数跨章。
- 锚点按块内高度恢复，误差半页；空块/旧锚点退回最近；译文/原文共享块（part），缺失回源。
- 双页页码 `floor(栏索引/2)`；奇数栏末页按起始栏，补尾栏扣测量。
- EPUB 跨章失败校验，旧请求不覆盖新章。
- 进度存 `chapterFraction`（0–1），已测量单页 1，未测量 EPUB 不写；译文开关不改值。
- 布局签名含章节/版式，两次测量一致恢复；PDF/EPUB 视觉页不受锚点影响，文本分页用块锚点。

## 验收与测试

- 跨章/布局：（`turn_crosses_to_next_chapter_start`）、（`turn_crosses_to_previous_chapter_end`）、（`epub_chapter_turn_failure_ignores_stale_request`）、（`chapter_end_survives_layout_growth`）、（`pager_layout_signature_distinguishes_chapters_and_layouts`）。
- 双页：（`double_page_maps_both_columns_to_same_page`）、（`double_last_page_scrolls_to_its_start_column`）、（`epub_double_last_page_uses_start_column`）。
- 几何：（`read_page_geometry_merges_translation_fragments`）、（`read_page_geometry_round_trips_translation_page`）、（`visible_translation_fragment_maps_to_source_block`）、（`visible_blocks_empty_when_nothing_intersects`）。
- 百分比：（`chapter_fraction_percent_uses_content_fraction`）、（`chapter_percent_weights_chapters_and_pages`）、（`progress_percent_persists`）、（`scroll_fraction_maps_scroll_range`）、（`epub_page_fraction_round_trips_pages`）、（`epub_paged_last_page_percent_matches_saved_fraction`）、（`single_page_chapter_counts_as_chapter_end`）、（`epub_single_page_last_chapter_reaches_book_end`）。
- EPUB：（`epub_unmeasured_no_progress`）、（`epub_paging_measured_resets`）。
