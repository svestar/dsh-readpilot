# 搜索面板多目标

- **ID：** FTR-069
- **名称：** 搜索面板多目标
- **状态：** active
- **代码：** `src/client/modules/notes/SearchPanelView.ts`（`SearchPanel`、`SearchAllDialog`）；`src/client/modules/notes/search-results.ts`（`SEARCH_TARGETS`、`createSearchRequestGate`、`fetchSearchResults`、`groupSearchHits`、`toggleSearchTarget`、`searchResultHintKeys`）；`src/client/modules/reader/use-search.ts`（`useSearch`）；`src/client/modules/reader/search-highlight.ts`（`literalMatchRanges`、`applySearchHighlight`、`clearSearchHighlight`）；`src/client/modules/reader/ReaderBodyView.ts`（`ReaderBodyView`）；`src/client/modules/reader/ReaderToolView.ts`（`parseReaderSearchResult`）；`src/client/modules/reader/search-tool-rows.ts`（`pickSearchRows`、`searchRowTitle`）
- **测试：** `tests/search-ui.test.ts`；`tests/search-highlight.test.ts`；`tests/reader-tool-view.test.ts`

## 行为

搜索面板支持正文、批注、长笔记、元数据四类目标，默认正文且至少保留一个，搜索中禁用切换。按目标分别调用 RPC 后分组展示，避免正文占满全局 `limit`；旧请求按序号丢弃。

正文与批注命中可跳转，分别使用命中章节 offset 与来源 offset，缺失时跳到章节开头。跳转后正文模式按结果查询词标出整章字面命中，目标块用强样式；进入视觉模式、关闭搜索、切换目标或换章时清除高亮。长笔记命中打开伴生长笔记标签；元数据只展示字段与值，不提供跳转。结果区与全量对话框显示分类计数、无法解析与本地失败；结果上限、扫描不完整与来源失败分开提示。“更多条目”按 `limit: 0` 请求，合并后轮询截断到 5000 条；`matches` 始终按目标顺序分组。

工具卡片解析四类命中并显示分类计数；最多 6 条，每个非空类别至少 1 条，其余轮询填充。正文与带 offset 的批注可跳转，长笔记与元数据只展示标题和片段。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `SearchPanel` | `src/client/modules/notes/SearchPanelView.ts:SearchPanel` | 搜索输入、目标筛选、结果分组与提示 |
| `SearchAllDialog` | `src/client/modules/notes/SearchPanelView.ts:SearchAllDialog` | 全量结果对话框 |
| `fetchSearchResults` | `src/client/modules/notes/search-results.ts:fetchSearchResults` | 按目标请求并合并结果 |
| `useSearch` | `src/client/modules/reader/use-search.ts:useSearch` | 面板状态、目标切换与命中跳转 |
| `parseReaderSearchResult` | `src/client/modules/reader/ReaderToolView.ts:parseReaderSearchResult` | 工具卡片解析四类命中 |

## 约束与失败行为

面板只在当前书且非扫描版显示，元数据也限当前书。目标为空回退正文，最后一个目标不可取消，搜索中不可切换。面板每目标最多 30 条，全量按 `limit: 0`。任一目标 RPC 失败会清空结果并报错，不展示部分成功；本地来源失败按 `localSkipped` 提示；长笔记依赖伴生面板。

## 验收与测试

- 正常路径：命中按目标稳定分组（`search_ui_groups_hits_in_target_order`）。
- 正常路径：高亮按字面、大小写不敏感且区间不重叠（`search_highlight_literal_ranges`）。
- 正常路径：正文高亮区分公共与目标块，译文不参与（`search_highlight_apply_separates_active_block`）。
- 边界：进入视觉模式清除高亮状态，切回不恢复（`search_highlight_clears_when_visual_mode_activates`）。
- 正常路径：结果使用自身查询词，不受输入框后续编辑影响（`search_ui_opens_hit_with_the_query_that_produced_results`）。
- 正常路径：每个目标独立请求并合并截断、正文/本地扫描与失败信息（`search_ui_fetches_each_target_and_merges_results`）。
- 边界：旧请求结果被丢弃，避免搜索中切换目标后筛选与结果错位（`search_ui_ignores_stale_requests`）。
- 边界：全量合并在 5000 条截断且保留各目标命中，返回结果按目标顺序分组（`search_ui_caps_merged_all_results`）。
- 边界：结果上限、扫描范围不完整与来源失败分别提示（`search_ui_separates_result_and_scan_truncation`）。
- 正常路径：工具卡片每类至少保留一条并显示分类计数（`reader_search_tool_rows_keep_one_per_target`）。
- 边界：未选目标时回退正文，最后一个目标不能被取消（`search_ui_defaults_to_text_when_no_target_is_selected`、`search_ui_keeps_at_least_one_target_in_order`）。
- 正常路径：工具卡片解析四类命中并兼容旧的无 `kind` 结果（`reader_search_tool_result_parses`、`reader_search_tool_result_parses_notes_and_metadata`）。
