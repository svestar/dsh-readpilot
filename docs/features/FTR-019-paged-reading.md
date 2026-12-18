# 分页阅读

- **ID：** FTR-019
- **名称：** 分页阅读
- **状态：** active
- **代码：** `src/client/modules/reader/paging.ts`（`measurePageMetrics`、`chapterFractionPercent`）；`src/client/modules/reader/paging-model.ts`（`pageOfAnchor`、`anchorAtPage`、`turnTarget`）；`src/client/modules/reader/page-geometry.ts`（`readPageGeometry`）；`src/client/modules/reader/use-text-pager.ts`（`useTextPager`）；`src/client/modules/reader/use-visual.ts`（`useVisual`）；`src/client/modules/reader/ReaderPanelView.ts`
- **测试：** `tests/page-anchor.test.ts`；`tests/page-geometry.test.ts`；`tests/paging.test.ts`；`tests/client-assembly.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

打开书籍按格式决定视图：PDF 始终分页；EPUB/txt/md 沿用阅读模式与单/双页布局，首次分页单页。控制栏、模式、重排见 [FTR-032](FTR-032-reader-settings.md)、[FTR-074](FTR-074-reading-mode.md)。

Reflowable 内容用 CSS 多栏：单页一栏、双页两栏。分页器保存内容锚点（章节、块、块比例或章首/章末），页码是布局投影。同章翻页是页 ± 1；末页前进到下一章章首，首页回退到上一章章末；章末锚点在译文到达后继续跟随布局，直到用户再次翻页。译文片段参与同块锚点几何，仅译文页也能定位。字号、页宽、单双页、图片或译文变化都会重测。

位置显示：文本与 EPUB 为本章页码与全书百分比；PDF 原版为页/总页数；PDF 重排为章节页；双页显示跨页序号。百分比按章节字数加权，文本页内比例由块锚点计算。页框与滚轮见 [FTR-054](FTR-054-reader-page-frame.md)。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `measurePageMetrics` | `src/client/modules/reader/paging.ts:measurePageMetrics` | 栏宽、栏数、页数、步长 |
| `chapterFractionPercent` | `src/client/modules/reader/paging.ts:chapterFractionPercent` | 块比例与字数百分比 |
| `pageOfAnchor` / `anchorAtPage` | `src/client/modules/reader/paging-model.ts:pageOfAnchor` | 锚点与页码互换 |
| `turnTarget` | `src/client/modules/reader/paging-model.ts:turnTarget` | 同章翻页与跨章判定 |
| `readPageGeometry` | `src/client/modules/reader/page-geometry.ts:readPageGeometry` | 抓取块矩形快照 |
| `useTextPager` | `src/client/modules/reader/use-text-pager.ts:useTextPager` | 锚点与翻页 |

## 约束与失败行为

- 页数是布局结果；视口、字号、布局或译文变化会重测并按锚点换页。
- 布局输入变化时暂停翻页，测量完成后恢复；连续输入合并，不按旧页数跨章。
- 锚点按块内高度比例恢复，长段落跨页可能有半页内误差；空块或旧锚点退回最近块。
- 译文与原文片段共享块索引，用 part 区分；译文关闭或缺失退回原文片段。
- 双页页码按 `floor(栏索引 / 2)` 计算，同一跨页的两栏属于同一页；奇数栏的最后一页按起始栏定位。
- 进度保存 `chapterFraction`（0–1），译文开关不改变保存值。
- 布局签名包含章节和版式，章节或布局切换后需连续两次测量一致才恢复翻页。
- PDF/EPUB 视觉页不受内容锚点影响，仅文本分页使用块锚点。

## 验收与测试

- 边界：跨章前进落章首，回翻落末页（`turn_crosses_to_next_chapter_start`、`turn_crosses_to_previous_chapter_end`）。
- 边界：译文使页数增长后章末锚点仍在末页（`chapter_end_survives_layout_growth`）。
- 正常：双页两栏映射同页（`double_page_maps_both_columns_to_same_page`）。
- 集成：译文片段合并、归一与零尺寸过滤（`read_page_geometry_merges_translation_fragments`）。
- 集成：适配器几何与锚点往返，仅译文页可定位（`read_page_geometry_round_trips_translation_page`）。
- 正常：译文片段可见时映射源块索引（`visible_translation_fragment_maps_to_source_block`）。
- 边界：无可见块时返回空集合（`visible_blocks_empty_when_nothing_intersects`）。
- 正常：全书百分比按块比例与字数计算（`chapter_fraction_percent_uses_content_fraction`）。
- 正常：进度保存章节内比例，重开按比例恢复（`progress_percent_persists`）。
- 正常：双页末页按起始栏滚动不重复（`double_last_page_scrolls_to_its_start_column`）。
- 边界：滚动与章内页比例往返（`scroll_fraction_maps_scroll_range`、`epub_page_fraction_round_trips_pages`）。
- 边界：布局签名区分章与版式（`pager_layout_signature_distinguishes_chapters_and_layouts`）。
