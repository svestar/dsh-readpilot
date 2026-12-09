# 搜索居中浮层

- **ID：** FTR-076
- **名称：** 搜索居中浮层
- **状态：** active
- **代码：** `src/client/modules/notes/SearchPanelView.ts`（`SearchPanel`）；`src/client/modules/notes/SearchMatchNav.ts`（`SearchMatchNav`）；`src/client/modules/reader/use-search.ts`（`useSearch`）；`src/client/modules/reader/search-match-store.ts`（`stepMatchOrdinal`、`publishSearchMatchNav`、`subscribeSearchMatchNav`）；`src/client/modules/reader/search-highlight.ts`（`applySearchHighlight`、`focusSearchMatch`、`searchMatchCount`）；`src/client/styles/shell-chat.ts`（`SHELL_CHAT_STYLES`）
- **测试：** `tests/search-overlay.test.ts`；`tests/search-highlight.test.ts`；`tests/search-ui.test.ts`

## 行为

搜索面板是居中浮层：打开时以 `position:fixed` 浮在阅读区上方，水平居中、距顶 8vh，不占文档流，正文容器尺寸、分页几何与当前页码都不变；关闭后阅读位置与页码保持原样。

浮层打开期间，输入词去掉首尾空白后就是当前章节正文的标注词：章节内全部字面命中都被标出，浮层显示「当前项序号/命中数」（未选中时序号为 0），「上一个 / 下一个」逐项跳转。跳转把目标命中标为当前项，其余命中保持普通标注，并按命中所在的块与块内字符偏移跳到该处；命中落在章节标题等没有块索引的文本里时跳到章首。

点击结果条目仍然关闭浮层并跳到该命中；焦点在输入框内时 `Esc` 也能关闭浮层。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `SearchPanel` | `src/client/modules/notes/SearchPanelView.ts:SearchPanel` | 浮层结构：输入、检索、命中计数与关闭 |
| `SearchMatchNav` | `src/client/modules/notes/SearchMatchNav.ts:SearchMatchNav` | 命中计数与上一个/下一个按钮 |
| `useSearch` | `src/client/modules/reader/use-search.ts:useSearch` | 浮层打开期间的标注词、命中数同步与逐项跳转 |
| `stepMatchOrdinal` | `src/client/modules/reader/search-match-store.ts:stepMatchOrdinal` | 逐项跳转的序号循环 |
| `publishSearchMatchNav` | `src/client/modules/reader/search-match-store.ts:publishSearchMatchNav` | 把计数与跳转发布给浮层 |
| `applySearchHighlight` | `src/client/modules/reader/search-highlight.ts:applySearchHighlight` | 标出容器内全部命中 |
| `focusSearchMatch` | `src/client/modules/reader/search-highlight.ts:focusSearchMatch` | 把某一处命中标为当前项并给出跳转目标 |
| `searchMatchCount` | `src/client/modules/reader/search-highlight.ts:searchMatchCount` | 最近一次标注的命中数 |
| `SHELL_CHAT_STYLES` | `src/client/styles/shell-chat.ts:SHELL_CHAT_STYLES` | 浮层定位与计数样式 |

## 约束与失败行为

- 不改变 RPC、数据格式与工具 schema；标注走 CSS Custom Highlight API，不插入节点，不影响正文排版。
- 逐项跳转复用既有 `selectChapter` 跳转路径，每次跳转会重新取一次章节内容，正文标注随之重建，当前项由 `useSearch` 补回。
- 视觉原版与扫描版没有可标注的正文 DOM，命中数为 0，跳转按钮禁用。
- 命中数为 0 时计数显示「本章无命中」；序号越界的跳转请求返回 `null`，不改变当前项。
- 关闭浮层会清除正文标注，不影响阅读位置与页码。

## 验收与测试

- 浮层打开时标出章节内全部命中，逐项跳转只把目标命中标为当前项（`search_overlay_marks_every_match_and_focuses_one`）。
- 当前项的块内偏移按块 textContent 计，含被跳过的列表序号（`search_overlay_focus_offset_counts_skipped_labels`）。
- 标注清除后当前项与命中数一并归零（`search_overlay_focus_is_dropped_when_highlight_clears`）。
- 逐项跳转在命中数内循环，没有当前项时按方向取首尾（`search_overlay_step_ordinal_wraps`）。
- 浮层打开期间输入词成为正文标注词，关闭后清除（`search_overlay_marks_hits_while_open`）。
- 逐项跳转按命中所在的块与块内偏移调用章节跳转（`search_overlay_steps_through_page_matches`）。
- 计数与上一个/下一个按钮的渲染与回调（`search_overlay_nav_counts_and_steps`）。
- 浮层样式不占文档流（`search_overlay_panel_stays_out_of_flow`）。
