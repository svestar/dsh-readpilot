# 可见页上下文

- **ID：** FTR-062
- **名称：** 可见页上下文
- **状态：** active
- **代码：** `src/client/modules/reader/use-visible-blocks.ts`（`useVisibleBlocks`、`publishedVisibleBlocks`）；`src/client/modules/reader/use-reading-progress.ts`（`useReadingProgress`）；`src/client/modules/sidebar/use-sidebar-progress.ts`（`useSidebarProgress`）；`src/host/modules/reading/visible-context.ts`（`buildVisibleContext`、`VISIBLE_TEXT_BUDGET`）；`src/host/modules/reading/tool-service.ts`（`toolContext`、`visibleContextOf`）；`src/shared/contracts/companion.ts`（`VisibleReadingContext`、`normalizeReadingView`）
- **测试：** `tests/visible-context.test.ts`；`tests/visible-blocks.test.ts`；`tests/api-companion.test.ts`

## 行为

文本与重排阅读时，主阅读和侧栏把当前可见块的索引与所属章节写入会话上下文（`view.chapterId`、`view.visibleBlocks`）。分页模式在翻页或测量完成后采集；滚动模式在停止滚动 300ms 后采集。

`reader_context` 新增 `visible`：Host 按块索引取章节文本，返回 `chapterId`、`chapterTitle`、`blocks`（`blockIndex`、`locator`、`characters`）、`text`、`characters`、`truncated`、`omittedBlocks`。`locator` 与 `reader_read` 同口径（`bookId:chapterId:章节字符偏移`），偏移按块间 `\n\n` 计算。预算 2400 字符，超出截断并标记，不注入整章。Agent 回答“这一页/这段”时先读 `visible`；视觉原版或未完成测量时为 `null`。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `useVisibleBlocks` / `publishedVisibleBlocks` | `src/client/modules/reader/use-visible-blocks.ts:useVisibleBlocks`；`src/client/modules/reader/use-visible-blocks.ts:publishedVisibleBlocks` | 采集可见块；只在归属与当前书/章/页一致时发布 |
| `useReadingProgress` / `useSidebarProgress` | `src/client/modules/reader/use-reading-progress.ts:useReadingProgress`；`src/client/modules/sidebar/use-sidebar-progress.ts:useSidebarProgress` | 把块索引写入 `view` |
| `buildVisibleContext` / `visibleContextOf` | `src/host/modules/reading/visible-context.ts:buildVisibleContext`；`src/host/modules/reading/tool-service.ts:visibleContextOf` | 取块文本、生成 locator、按预算截断 |
| `normalizeReadingView` | `src/shared/contracts/companion.ts:normalizeReadingView` | 校验章节 id 与块索引 |

## 约束与失败行为

块索引来自渲染节点的 `data-block-index`（由 `visibleBlockIndices` 按容器矩形判定），与解析章节 `blocks` 下标一致；视觉原版没有块节点。采集结果绑定书、章与页；任一变化、布局测量中或非文本模式下立即停止发布，直到下一次采集完成，避免旧页文本配到新位置。非整数、负数与越界索引被忽略，重复去重，单次最多 300 个。全部无效时不返回 `visible`，但 `view`、`progress`、`readingSource` 仍有效。功能只读；滚动最多延迟 300ms。

## 验收与测试

- 正常路径：按块索引拼接文本，并按 `\n\n` 口径生成 locator 与字数（`visible_context_builds_text_locators_and_offsets`）。
- 正常路径：`reader_context` 只返回可见块，不含同章其他块（`reader_context_returns_visible_blocks_without_the_whole_chapter`）。
- 正常路径：只有采集归属与当前页一致时才发布块（`visible_blocks_publish_only_for_the_collected_page`）。
- 边界：视觉模式、布局测量中、翻页或切换分页/滚动后不发布旧块（`visible_blocks_are_hidden_outside_text_mode`、`visible_blocks_are_hidden_while_layout_is_measuring`、`visible_blocks_are_hidden_when_the_page_changes_until_recollected`）。
- 边界：切书或切章后不发布旧块，切到视觉模式后 `visible` 为 `null`（`visible_blocks_are_hidden_after_switching_book_or_chapter`、`reader_context_drops_visible_blocks_after_switching_to_visual_mode`）。
- 边界：越界、重复与非整数索引被忽略；超出预算时截断并报告 `omittedBlocks`（`visible_context_ignores_unknown_and_duplicate_indexes`、`visible_context_truncates_to_budget_and_reports_omitted_blocks`）。
