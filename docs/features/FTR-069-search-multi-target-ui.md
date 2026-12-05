# 搜索面板多目标

- **ID：** FTR-069
- **名称：** 搜索面板多目标
- **状态：** active
- **代码：** `src/client/modules/notes/SearchPanelView.ts`（`SearchPanel`、`SearchAllDialog`）；`src/client/modules/notes/search-results.ts`（`SEARCH_TARGETS`、`createSearchRequestGate`、`fetchSearchResults`、`groupSearchHits`、`toggleSearchTarget`、`searchResultHintKeys`）；`src/client/modules/reader/use-search.ts`（`useSearch`）；`src/client/modules/reader/search-highlight.ts`（`literalMatchRanges`、`applySearchHighlight`、`clearSearchHighlight`）；`src/client/modules/reader/ReaderBodyView.ts`（`ReaderBodyView`）；`src/client/modules/reader/ReaderToolView.ts`（`parseReaderSearchResult`）；`src/client/modules/reader/search-tool-rows.ts`（`pickSearchRows`、`searchRowTitle`）
- **测试：** `tests/search-ui.test.ts`；`tests/search-highlight.test.ts`；`tests/reader-tool-view.test.ts`

## 行为

阅读器搜索面板增加正文、批注、长笔记、元数据四个目标筛选，默认只选正文，点击切换且至少保留一个；搜索进行中目标按钮禁用。搜索按目标分别调用 RPC，再按 text → annotations → notes → metadata 分组展示，避免正文命中占满全局 `limit`；旧请求通过请求序号丢弃，不会覆盖新筛选的结果。

正文与批注命中可跳转：正文使用章节 offset，批注使用来源里的章节 offset；没有 offset 时跳到章节开头。跳转后正文模式标出当前章节所有字面命中，目标块用更强样式；视觉模式不显示高亮；关闭搜索、切换目标或换章时清除。长笔记命中打开右侧伴生长笔记标签并载入该笔记。元数据命中只展示书名/作者/标签字段与值，不提供跳转。结果区与“更多条目”对话框都显示分类计数、无法解析书籍与本地来源失败提示；结果上限、扫描范围不完整与来源失败分开提示，不把扫描完成误报为截断。“更多条目”按 `limit: 0` 请求每个目标，合并后按目标轮询截断到 5000 条并标记截断；返回的 `matches` 始终按目标顺序分组。

工具结果卡片解析四类命中，标题显示分类计数。卡片最多显示 6 条，但每个非空类别至少保留 1 条，其余名额轮询填充；正文与带 offset 的批注显示跳转按钮，长笔记与元数据只展示标题和片段。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `SearchPanel` | `src/client/modules/notes/SearchPanelView.ts:SearchPanel` | 搜索输入、目标筛选、结果分组与提示 |
| `SearchAllDialog` | `src/client/modules/notes/SearchPanelView.ts:SearchAllDialog` | 全量结果对话框 |
| `fetchSearchResults` | `src/client/modules/notes/search-results.ts:fetchSearchResults` | 按目标请求并合并结果 |
| `useSearch` | `src/client/modules/reader/use-search.ts:useSearch` | 面板状态、目标切换与命中跳转 |
| `parseReaderSearchResult` | `src/client/modules/reader/ReaderToolView.ts:parseReaderSearchResult` | 工具卡片解析四类命中 |

## 约束与失败行为

面板只在 `screen.kind === 'book'` 且非扫描版时显示，检索范围始终是当前书；元数据也只包含当前书。目标为空时回退正文；最后一个目标不能被取消，搜索中不能切换目标。单次面板搜索每个目标最多 30 条；“更多条目”每个目标按 `limit: 0` 请求。任一目标 RPC 失败会显示搜索失败并清空结果，不展示部分成功结果。本地来源失败通过 Host 的 `localSkipped` 计数提示，不阻断其他目标。长笔记打开依赖伴生面板。

## 验收与测试

- 正常路径：命中按目标稳定分组（`search_ui_groups_hits_in_target_order`）。
- 正常路径：高亮按字面、大小写不敏感且区间不重叠（`search_highlight_literal_ranges`）。
- 正常路径：每个目标独立请求并合并截断、正文/本地扫描与失败信息（`search_ui_fetches_each_target_and_merges_results`）。
- 边界：旧请求结果被丢弃，避免搜索中切换目标后筛选与结果错位（`search_ui_ignores_stale_requests`）。
- 边界：全量合并在 5000 条截断且保留各目标命中，返回结果按目标顺序分组（`search_ui_caps_merged_all_results`）。
- 边界：结果上限、扫描范围不完整与来源失败分别提示（`search_ui_separates_result_and_scan_truncation`）。
- 正常路径：工具卡片每类至少保留一条并显示分类计数（`reader_search_tool_rows_keep_one_per_target`）。
- 边界：未选目标时回退正文，最后一个目标不能被取消（`search_ui_defaults_to_text_when_no_target_is_selected`、`search_ui_keeps_at_least_one_target_in_order`）。
- 正常路径：工具卡片解析正文，并兼容旧的无 `kind` 结果（`reader_search_tool_result_parses`）。
- 正常路径：工具卡片解析批注、长笔记与元数据，非法字段被忽略（`reader_search_tool_result_parses_notes_and_metadata`）。
