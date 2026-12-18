# 搜索面板多目标

- **ID：** FTR-069
- **名称：** 搜索面板多目标
- **状态：** active
- **代码：** `src/client/modules/notes/SearchPanelView.ts`（`SearchPanel`、`SearchAllDialog`）；`src/client/modules/notes/search-results.ts`（`fetchSearchResults`、`groupSearchHits`、`toggleSearchTarget`、`searchResultHintKeys`）；`src/client/modules/reader/use-search.ts`（`useSearch`）；`src/client/modules/reader/search-highlight.ts`（`literalMatchRanges`、`applySearchHighlight`、`clearSearchHighlight`）；`src/client/modules/reader/ReaderBodyView.ts`（`ReaderBodyView`）；`src/client/modules/reader/ReaderToolView.ts`（`parseReaderSearchResult`）；`src/client/modules/reader/search-tool-rows.ts`（`pickSearchRows`）
- **测试：** `tests/search-ui.test.ts`；`tests/search-highlight.test.ts`；`tests/reader-tool-view.test.ts`

## 行为

面板支持正文、批注、长笔记、元数据四类目标，默认正文且至少保留一个，搜索中禁用切换；按目标分别 RPC 后分组，旧请求按序号丢弃。

正文与批注命中可跳转，分别用命中与来源 offset，缺失跳章首。跳转后正文模式按结果查询词标整章字面命中（可跨内联元素），目标块用强样式；视觉模式、关闭搜索、切目标或换章清除。长笔记开伴生标签；元数据只展示字段值。结果区与全量框显示分类计数与失败提示，上限、扫描、来源失败分开。“更多条目”用结果 `query` 按 `limit: 0` 请求并轮询截断到 5000 条；`matches` 按目标分组。

工具卡片解析四类命中并显示计数；最多 6 条，每类至少 1 条，其余轮询填充；正文与带 offset 的批注可跳，其余只展示摘要。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `SearchPanel` | `src/client/modules/notes/SearchPanelView.ts:SearchPanel` | 输入、目标筛选、分组与提示 |
| `SearchAllDialog` | `src/client/modules/notes/SearchPanelView.ts:SearchAllDialog` | 全量结果框 |
| `fetchSearchResults` | `src/client/modules/notes/search-results.ts:fetchSearchResults` | 按目标请求合并结果 |
| `useSearch` | `src/client/modules/reader/use-search.ts:useSearch` | 面板状态、切目标与命中跳转 |
| `parseReaderSearchResult` | `src/client/modules/reader/ReaderToolView.ts:parseReaderSearchResult` | 工具卡解析四类命中 |

## 约束与失败行为

面板限当前书非扫描版可见，元数据限当前书。目标为空回退正文，末个不可取消，搜索中不可切换。每目标最多 30 条，全量按 `limit: 0`。任一目标失败即清空；本地失败按 `localSkipped` 提示。分隔符 offset 归前块。列表符号与脚注标号不高亮。

## 验收与测试

- 正常路径：命中按目标分组（`search_ui_groups_hits_in_target_order`）。
- 正常路径：高亮按字面、忽略大小写、区间不重叠（`search_highlight_literal_ranges`）。
- 正常路径：正文高亮分公共/目标块，译文不参与（`search_highlight_apply_separates_active_block`）。
- 正常路径：命中跨块内内联节点（`search_highlight_matches_across_inline_nodes_within_a_block`）。
- 边界：分隔符 offset 归前块（`search_highlight_offset_in_block_separator_belongs_to_previous_block`）。
- 边界：视觉模式清高亮，切回不恢复（`search_highlight_clears_when_visual_mode_activates`）。
- 正常路径：结果用自身查询词，不受输入框后续编辑影响（`search_ui_opens_hit_with_the_query_that_produced_results`）。
- 边界：“更多条目”用结果 query 请求全量（`search_ui_more_dialog_uses_result_query`）。
- 正常路径：每目标独立请求并合并截断、扫描与失败（`search_ui_fetches_each_target_and_merges_results`）。
- 边界：旧请求丢弃，避免切目标后筛选与结果错位（`search_ui_ignores_stale_requests`）。
- 边界：全量合并截断到 5000 条，保留各目标命中并按目标分组（`search_ui_caps_merged_all_results`）。
- 边界：上限、扫描不全与失败分别提示（`search_ui_separates_result_and_scan_truncation`）。
- 正常路径：工具卡片每类至少一条并显示计数（`reader_search_tool_rows_keep_one_per_target`）。
- 边界：未选目标回退正文，末个目标不可取消（`search_ui_defaults_to_text_when_no_target_is_selected`、`search_ui_keeps_at_least_one_target_in_order`）。
- 正常路径：工具卡解析四类命中，兼容旧结果（`reader_search_tool_result_parses`、`reader_search_tool_result_parses_notes_and_metadata`）。
