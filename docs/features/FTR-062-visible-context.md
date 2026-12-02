# 可见页上下文

- **ID：** FTR-062
- **名称：** 可见页上下文
- **状态：** active
- **代码：** `src/client/modules/reader/use-visible-blocks.ts`（`useVisibleBlocks`、`publishedVisibleBlocks`）；`src/client/modules/reader/use-reading-progress.ts`（`useReadingProgress`）；`src/client/modules/sidebar/use-sidebar-progress.ts`（`useSidebarProgress`）；`src/host/modules/reading/visible-context.ts`（`buildVisibleContext`、`visibleRangeOf`、`VISIBLE_TEXT_BUDGET`）；`src/host/modules/reading/tool-service.ts`（`toolContext`、`visiblePayloadOf`）；`src/shared/contracts/companion.ts`（`VisibleReadingContext`、`normalizeReadingView`）
- **测试：** `tests/visible-context.test.ts`；`tests/visible-blocks.test.ts`；`tests/api-companion.test.ts`

## 行为

文本/重排阅读时，主阅读和侧栏写入可见块索引与章节（`view.chapterId`、`view.visibleBlocks`）；分页在翻页或测量后采集，滚动在停止 300ms 后采集。

`reader_context` 返回两部分：

- `visible`：当前可见块文本、块级 `locator` 与截断标记（`truncated`/`omittedBlocks`），预算 2400；`locator` 与 `reader_read` 同口径（块间 `\n\n` 偏移）。
- `visibleRange`：只给位置：`chapterId`、`blockStart`/`blockEnd`（0-based 闭区间）、`offsetStart`/`offsetEnd`（章节偏移），不含正文，可直接用于后续读取。

回答“这页/这段”时先读 `visible`；视觉原版或未测量时两者为 `null`。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `useVisibleBlocks` / `publishedVisibleBlocks` | `src/client/modules/reader/use-visible-blocks.ts:useVisibleBlocks`；`src/client/modules/reader/use-visible-blocks.ts:publishedVisibleBlocks` | 采集可见块；归属与当前书/章/页一致时发布 |
| `useReadingProgress` / `useSidebarProgress` | `src/client/modules/reader/use-reading-progress.ts:useReadingProgress`；`src/client/modules/sidebar/use-sidebar-progress.ts:useSidebarProgress` | 把块索引写入 `view` |
| `buildVisibleContext` / `visibleRangeOf` / `visiblePayloadOf` | `src/host/modules/reading/visible-context.ts:buildVisibleContext`；`src/host/modules/reading/visible-context.ts:visibleRangeOf`；`src/host/modules/reading/tool-service.ts:visiblePayloadOf` | 取块文本/locator；算块与字符范围 |

## 约束与失败行为

块索引来自 `data-block-index`（由 `visibleBlockIndices` 判定），与章节 `blocks` 下标一致；视觉原版无块节点。结果绑定书/章/页；任一变化、测量中或非文本模式即停止发布。非整数/负数/越界索引忽略，重复去重，上限 300。全部无效时两者为 `null`，但 `view`、`progress`、`readingSource` 仍有效。只读；滚动延迟 ≤300ms。

## 验收与测试

- 正常路径：按块索引拼接文本，按 `\n\n` 口径生成 locator 与字数（`visible_context_builds_text_locators_and_offsets`）。
- 正常路径：`reader_context` 只返回可见块，不含同章其他块（`reader_context_returns_visible_blocks_without_the_whole_chapter`）。
- 正常路径：只有采集归属与当前页一致时才发布块（`visible_blocks_publish_only_for_the_collected_page`）。
- 边界：视觉模式、测量中、翻页或切换分页/滚动后不发布旧块（`visible_blocks_are_hidden_outside_text_mode`、`visible_blocks_are_hidden_while_layout_is_measuring`、`visible_blocks_are_hidden_when_the_page_changes_until_recollected`）。
- 边界：切书/切章后不发布旧块，切到视觉模式后 `visible` 为 `null`（`visible_blocks_are_hidden_after_switching_book_or_chapter`、`reader_context_drops_visible_blocks_after_switching_to_visual_mode`）。
- 边界：`visibleRange` 报告块与字符范围，视觉模式为 `null`（`visible_range_reports_block_and_character_bounds`）。
- 边界：越界/重复索引被忽略；超预算截断并报告 `omittedBlocks`（`visible_context_ignores_unknown_and_duplicate_indexes`、`visible_context_truncates_to_budget_and_reports_omitted_blocks`）。
