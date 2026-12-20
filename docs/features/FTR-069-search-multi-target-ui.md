# 搜索面板多目标

- **ID：** FTR-069
- **名称：** 搜索面板多目标
- **状态：** active
- **代码：** `src/client/modules/notes/SearchPanelView.ts`（`SearchPanel`、`SearchAllDialog`）；`src/client/modules/notes/search-results.ts`（`fetchSearchResults`、`groupSearchHits`、`toggleSearchTarget`、`searchResultHintKeys`）；`src/client/modules/reader/use-search.ts`（`useSearch`）；`src/client/modules/reader/search-highlight.ts`（`literalMatchRanges`、`applySearchHighlight`、`clearSearchHighlight`）；`src/client/modules/reader/ReaderBodyView.ts`（`ReaderBodyView`）；`src/client/modules/reader/ReaderToolView.ts`（`parseReaderSearchResult`）；`src/client/modules/reader/search-tool-rows.ts`（`pickSearchRows`）
- **测试：** `tests/search-ui.test.ts`；`tests/search-highlight.test.ts`；`tests/reader-tool-view.test.ts`；`tests/search-fallback-ui.test.ts`

## 行为

面板支持正文/批注/长笔记/元数据四目标，默认正文、至少留一，搜索中禁切；分目标 RPC 后分组，旧请求按序丢弃。

正文/批注可跳（命中/来源 offset，缺则章首）；跳转后正文按结果 query 标整章字面命中（含内联），目标块强样式，视觉/关闭/切目标/换章清除。长笔记开标签，元数据示值。结果区/全量框示计数、失败及上限/扫描/来源；降级按最终 `provider`/`mode`：均 `literal` 且来源语义/混合留原提示，其余通用文案（不称不可用），未知 provider 示通用标签与名。更多条目用结果 `query` 以 `limit: 0` 截断 5000；`matches` 按目标分组。

工具卡解析四类命中计数；最多 6 条、每类至少 1 条，余下轮询；正文与带 offset 批注可跳，余示摘要。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `SearchPanel` | `src/client/modules/notes/SearchPanelView.ts:SearchPanel` | 输入/筛选/分组/提示 |
| `SearchAllDialog` | `src/client/modules/notes/SearchPanelView.ts:SearchAllDialog` | 全量框 |
| `fetchSearchResults` | `src/client/modules/notes/search-results.ts:fetchSearchResults` | 分目标合并 |
| `useSearch` | `src/client/modules/reader/use-search.ts:useSearch` | 状态/切目标 |
| `parseReaderSearchResult` | `src/client/modules/reader/ReaderToolView.ts:parseReaderSearchResult` | 解析四类命中 |

## 约束与失败行为

限当前书非扫描版，元数据限本书。目标空回退正文，末个保留，搜索中禁切。每目标≤30 条，全量 `limit: 0`。任一目标失败即清空，本地失败示 `localSkipped`；分隔符归前块，列表符号/脚注不高亮。

## 验收与测试

- 分组（`search_ui_groups_hits_in_target_order`）；默认正文/末个保留（`search_ui_defaults_to_text_when_no_target_is_selected`、`search_ui_keeps_at_least_one_target_in_order`）。
- 字面/大小写/不重叠（`search_highlight_literal_ranges`）；公共/目标块/译文（`search_highlight_apply_separates_active_block`）；跨内联（`search_highlight_matches_across_inline_nodes_within_a_block`）；分隔符（`search_highlight_offset_in_block_separator_belongs_to_previous_block`）；视觉清除（`search_highlight_clears_when_visual_mode_activates`）。
- 结果词/更多 query（`search_ui_opens_hit_with_the_query_that_produced_results`）（`search_ui_more_dialog_uses_result_query`）。
- 目标合并（`search_ui_fetches_each_target_and_merges_results`）；旧请求（`search_ui_ignores_stale_requests`）；全量 5000（`search_ui_caps_merged_all_results`）；提示分开（`search_ui_separates_result_and_scan_truncation`）。
- 工具卡（`reader_search_tool_rows_keep_one_per_target`）；四类命中（`reader_search_tool_result_parses`、`reader_search_tool_result_parses_notes_and_metadata`）。
- 降级提示按最终 `provider`/`mode`：均 `literal` 且来源语义/混合留原提示，其他通用文案不称不可用（`search_ui_fallback_hint_matches_source`）（`search_ui_custom_semantic_name_uses_generic_fallback_hint`）。
- 未知 provider 示非空通用标签名（`search_ui_unknown_provider_label_is_not_empty`）。
