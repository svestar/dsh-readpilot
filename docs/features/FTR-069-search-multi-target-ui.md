# 搜索面板多目标

- **ID：** FTR-069
- **名称：** 搜索面板多目标
- **状态：** active
- **代码：** `src/client/modules/notes/SearchPanelView.ts`（`SearchPanel`、`SearchAllDialog`）；`src/client/modules/notes/search-results.ts`（`fetchSearchResults`、`groupSearchHits`、`toggleSearchTarget`、`searchResultHintKeys`）；`src/client/modules/reader/use-search.ts`（`useSearch`）；`src/client/modules/reader/search-highlight.ts`（`literalMatchRanges`、`applySearchHighlight`、`clearSearchHighlight`）；`src/client/modules/reader/ReaderBodyView.ts`（`ReaderBodyView`）；`src/client/modules/reader/ReaderToolView.ts`（`parseReaderSearchResult`）；`src/client/modules/reader/search-tool-rows.ts`（`pickSearchRows`）
- **测试：** `tests/search-ui.test.ts`；`tests/search-highlight.test.ts`；`tests/reader-tool-view.test.ts`；`tests/search-fallback-ui.test.ts`

## 行为

面板支持正文/批注/长笔记/元数据四种目标，默认正文、至少留一，搜索中禁切换；按目标分别 RPC 后分组，旧请求按序号丢弃。

正文与批注可跳转：分别用命中与来源 offset，缺失跳章首；跳转后正文按结果查询词标整章字面命中（含内联），目标块强样式，视觉/关闭/切目标/换章清除。长笔记开伴生标签，元数据展示值。结果区/全量框显示计数与失败，上限/扫描/来源失败分开；降级按 `fallback.from`：语义/混合留原提示，其他用通用文案，未知 provider 显示通用标签与名。更多条目用结果 `query` 以 `limit: 0` 截断 5000；`matches` 按目标分组。

工具卡解析四类命中并计数；最多 6 条、每类至少 1 条，余下轮询填充；正文与带 offset 批注可跳，其余只展示摘要。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `SearchPanel` | `src/client/modules/notes/SearchPanelView.ts:SearchPanel` | 输入、目标筛选、分组与提示 |
| `SearchAllDialog` | `src/client/modules/notes/SearchPanelView.ts:SearchAllDialog` | 全量结果框 |
| `fetchSearchResults` | `src/client/modules/notes/search-results.ts:fetchSearchResults` | 按目标请求合并 |
| `useSearch` | `src/client/modules/reader/use-search.ts:useSearch` | 面板状态、切目标与跳转 |
| `parseReaderSearchResult` | `src/client/modules/reader/ReaderToolView.ts:parseReaderSearchResult` | 工具卡解析四类命中 |

## 约束与失败行为

面板限当前书非扫描版，元数据限本书。目标为空回退正文，末个不可取消，搜索中禁切。每目标最多 30 条，全量按 `limit: 0`。任一目标失败即清空，本地失败提示 `localSkipped`；分隔符归前块，列表符号与脚注不高亮。

## 验收与测试

- 按目标分组（`search_ui_groups_hits_in_target_order`）；未选回退正文、末个不可取消（`search_ui_defaults_to_text_when_no_target_is_selected`、`search_ui_keeps_at_least_one_target_in_order`）。
- 高亮字面/忽略大小写/不重叠（`search_highlight_literal_ranges`）；公共/目标块、译文不参与（`search_highlight_apply_separates_active_block`）；跨内联节点（`search_highlight_matches_across_inline_nodes_within_a_block`）；分隔符归前块（`search_highlight_offset_in_block_separator_belongs_to_previous_block`）；视觉模式清除不恢复（`search_highlight_clears_when_visual_mode_activates`）。
- 结果用自身词（`search_ui_opens_hit_with_the_query_that_produced_results`）；更多条目用结果 query 取全量（`search_ui_more_dialog_uses_result_query`）。
- 每目标独立请求合并截断/扫描/失败（`search_ui_fetches_each_target_and_merges_results`）；旧请求丢弃（`search_ui_ignores_stale_requests`）；全量截断 5000 保留各目标（`search_ui_caps_merged_all_results`）；上限/扫描/失败分开提示（`search_ui_separates_result_and_scan_truncation`）。
- 工具卡每类至少一条并计数（`reader_search_tool_rows_keep_one_per_target`）；解析四类命中兼容旧结果（`reader_search_tool_result_parses`、`reader_search_tool_result_parses_notes_and_metadata`）。
- 语义/混合降级留语义提示，其他用通用文案（`search_ui_fallback_hint_matches_source`）。
- 未知 provider 显示非空通用标签与名（`search_ui_unknown_provider_label_is_not_empty`）。
