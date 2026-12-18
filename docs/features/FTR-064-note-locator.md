# 批注 locator 定位

- **ID：** FTR-064
- **名称：** 批注 locator 定位
- **状态：** active
- **代码：** `src/host/modules/notes/tool-service.ts`（`toolNote`、`parseLocator`）；`src/host/modules/notes/tools.ts`（`reader_note`）；`src/host/modules/reading/block-offsets.ts`（`blockIndexAtOffset`、`blockOffsets`）
- **测试：** `tests/note-locator.test.ts`

## 行为

`reader_note` 的 `add` 可直接接收 `locator`（`bookId:chapterId:章节字符偏移`，来自 `reader_read` 或 `reader_search`）。提供 locator 时，`book`、`chapter`、`blockIndex`、`offset` 都可省略；Host 从 locator 解析书与章节，并把章节字符偏移反推为 0-based 块索引与块内偏移后写入批注。

locator 与显式 `book`/`chapter` 同时提供时必须指向同一本书与同一章节，否则返回 `invalid-note`；locator 格式错误或偏移超出章节返回 `invalid-note`，章节不存在返回 `chapter-not-found`。`locator` 只用于 `add`，用于 `list`/`update`/`delete` 返回 `invalid-note`。不提供 locator 且传入 `blockIndex` 时，`offset` 为块内字符偏移（缺省 0），校验块存在且 `offset` 不超过块文本长度；不传 `blockIndex` 而传 `offset` 时，`offset` 为章节字符偏移，要求非负整数且不超过章节长度，再反推块与块内偏移；两者都省略取块 0、偏移 0；非法均返回 `invalid-note`。`reader_bookmark` 的章节 `offset` 走同一章节偏移校验，非法返回 `invalid-note` 而非回退到开头。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `parseLocator` | `src/host/modules/notes/tool-service.ts:parseLocator` | 解析 bookId、chapterId 与非负偏移 |
| `toolNote` | `src/host/modules/notes/tool-service.ts:toolNote` | 解析 locator、校验冲突、反推块位置 |
| `blockIndexAtOffset` / `blockOffsets` | `src/host/modules/reading/block-offsets.ts:blockIndexAtOffset`；`src/host/modules/reading/block-offsets.ts:blockOffsets` | 字符偏移反查块索引与块内偏移 |
| `reader_note` | `src/host/modules/notes/tools.ts:reader_note` | 工具 schema 与说明 |

## 约束与失败行为

locator 必须恰好三段且 offset 为非负整数；bookId 与 chapterId 必须存在。块内偏移用于高亮恢复；落在块间分隔符的偏移归前块并裁剪到块文本长度；与 `reader_context.visibleRange` 可组合：先按范围读取，再用返回的 locator 批注。批注仍要求非空 `quote`。写入后按原有流程重建笔记上下文并生成可撤销回执。`reader_mark` 仍只接受显式书籍与章节参数。

## 验收与测试

- 正常路径：只传 locator 即可在正确块与块内偏移创建批注（`reader_note_consumes_a_locator`）。
- 边界：locator 与 book/chapter 不一致、格式错误、越界或用于非 add 均返回 `invalid-note`；不存在的章节返回 `chapter-not-found`（`reader_note_rejects_locator_conflicts`）。
- 边界：分隔符偏移归前块并裁剪（`locator_offset_in_a_block_separator_clamps_to_previous_block`）。
- 边界：不提供 locator 时显式 blockIndex/offset 越界返回 `invalid-note`，合法位置写入（`reader_note_rejects_out_of_range_block_and_offset`）。
- 边界：不传 blockIndex 时 `offset` 按章节偏移反推块与块内偏移，负数/小数/越界返回 `invalid-note`（`reader_note_offset_without_block_index_uses_chapter_offset`）。
- 边界：书签章节偏移为负数、小数或超出章节返回 `invalid-note`，省略时为 0（`reader_bookmark_rejects_invalid_chapter_offset`）。
