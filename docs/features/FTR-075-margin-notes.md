# 批注页边注与书签位置

- **ID：** FTR-075
- **名称：** 批注页边注与书签位置
- **状态：** active
- **代码：** `src/client/modules/notes/bookmark-position.ts`（`readingSpot`、`readBlockSpans`、`currentReadingSpot`、`bookmarkPosition`）；`src/client/modules/notes/margin-notes.ts`（`marginRoom`、`stackTops`、`floatBox`、`anchorRects`、`hasMarginBody`、`createMarginCard`）；`src/client/modules/notes/use-margin-notes.ts`（`useMarginNotes`）；`src/client/modules/notes/use-notes.ts`（`toggleBookmark`、`openNote`、`openMarkedNote`）；`src/client/modules/notes/note-fields.ts`（`noteFieldsOf`）；`src/client/styles/reader.ts`（`READER_STYLES`）
- **测试：** `tests/margin-notes.test.ts`

## 行为

书签记录当前阅读位置而不是章首：取阅读上缘所在的源文块，被上缘切过时按上缘之上高度占块高的比例换算块内偏移，偏移与块文本长度同口径。点击书签按真实块与偏移跳转并闪烁；EPUB 重排模式同章点击同样跳转。

写了内容的批注贴到锚点旁边：卡片顶边与高亮首行对齐，过密时按实测高度顺延。页边放不下时退化为浮层，点击高亮才出现，再点一次或点关闭收起。卡片正文点开既有编辑框，删除走既有反馈层，成功可撤销；纯划线与书签不占页边。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `readingSpot` | `src/client/modules/notes/bookmark-position.ts:readingSpot` | 按阅读顺序取首个越过上缘的块并换算偏移 |
| `readBlockSpans` | `src/client/modules/notes/bookmark-position.ts:readBlockSpans` | 量出可见源文块的上下边缘与文本长度 |
| `currentReadingSpot` | `src/client/modules/notes/bookmark-position.ts:currentReadingSpot` | 容器与正文列求交后给出阅读位置 |
| `bookmarkPosition` | `src/client/modules/notes/bookmark-position.ts:bookmarkPosition` | 量不到正文块时退回章首 |
| `marginRoom` | `src/client/modules/notes/margin-notes.ts:marginRoom` | 正文右侧可用页边宽度 |
| `stackTops` | `src/client/modules/notes/margin-notes.ts:stackTops` | 卡片对齐锚点并顺延避让 |
| `floatBox` | `src/client/modules/notes/margin-notes.ts:floatBox` | 浮层定位，放不下时翻到上方 |
| `createMarginCard` | `src/client/modules/notes/margin-notes.ts:createMarginCard` | 卡片结构：编辑、删除、收起 |
| `useMarginNotes` | `src/client/modules/notes/use-margin-notes.ts:useMarginNotes` | 读高亮矩形、判定模式、重绘并接管窄屏点击 |
| `openMarkedNote` | `src/client/modules/notes/use-notes.ts:openMarkedNote` | 高亮点击先交给浮层，未接管才开编辑框 |

## 约束与失败行为

页边注层挂在阅读容器上、绝对定位且不参与正文流，正文宽度与分页几何不变；只画可视区内的高亮，翻页、滚动、字号与窗口变化时重排。该层复用笔记层类名，文本收集与搜索高亮都会跳过。书签沿用 `notes.add` 既有字段，不改变 RPC、数据格式与工具 schema，旧书签仍可跳转。

只覆盖文本表面（TXT/Markdown、EPUB 与 PDF 重排）；原版 PDF 与原版 EPUB 没有可测正文块，书签退回章首，也不画页边注。偏移按高度比例换算，换行不均时是近似值。

## 验收与测试

- 正常路径：书签偏移跟随阅读上缘（`bookmark_spot_follows_reading_edge`）。
- 正常路径：双栏按左栏优先的阅读顺序取块（`bookmark_spot_reads_double_column_in_order`）。
- 边界：块跨页时上缘之上的部分参与换算（`bookmark_spot_keeps_the_part_above_the_edge`）。
- 正常路径：容器与正文列求交后量出可见块位置（`bookmark_spot_measures_the_visible_column`）。
- 边界：量不到正文块时书签退回章首（`bookmark_spot_falls_back_to_chapter_start`）。
- 正常路径：记录的偏移可换算回块内比例用于跳回（`bookmark_spot_maps_back_to_block_fraction`）。
- 正常路径：页边够宽时给出页边区域（`margin_room_needs_space_beside_the_column`）。
- 正常路径：卡片对齐锚点并在过密时顺延（`margin_cards_align_with_anchor_and_stack`）。
- 边界：下方放不下时浮层翻到上方（`margin_float_flips_above_when_blocked`）。
- 正常路径：同一批注的多段高亮合成一个锚点（`margin_anchor_unions_highlight_hits`）。
- 正常路径：卡片正文与删除分别触发编辑与删除（`margin_card_opens_and_deletes_through_handlers`）。
- 边界：浮层卡片可收起（`margin_float_card_can_be_dismissed`）。
- 边界：没有正文的划线与书签不占页边（`margin_card_skips_notes_without_body`）。
