# 块范围读取

- **ID：** FTR-063
- **名称：** 块范围读取
- **状态：** active
- **代码：** `src/host/modules/reading/block-offsets.ts`（`blockRangeOf`、`blockIndexAtOffset`、`nextBlockAtOffset`、`blockOffsets`）；`src/host/modules/reading/tool-service.ts`（`toolRead`）；`src/host/modules/reading/tools.ts`（`reader_read`）
- **测试：** `tests/block-range.test.ts`

## 行为

`reader_read` 在原有 `offset` 读取之外支持块范围：`blockStart`/`blockEnd` 是 0-based 闭区间，省略 `blockEnd` 时只读 `blockStart` 一块。Host 按块间 `\n\n` 的章节文本口径把块范围换算成字符区间并返回该区间文本。

块范围请求与 `offset` 互斥，同时提供返回 `invalid-read`。读取仍受 `limit` 约束（默认 4000、上限 8000），不会越过块范围末尾；被截断时返回本次最后触及的 `blockEnd` 与 `nextBlock`（第一个仍有未读文本的块，截断落在 `\n\n` 时前进到下一块），范围读完时 `nextBlock` 为 `null`。

返回沿用 `offset`/`limit`/`text`/`nextOffset`/`hasMore`/`locator`/`jumpUrl`，并增加 `blockStart`、`blockEnd`、`nextBlock`、`source` 与 `range`；`source.location` 是统一 `DocumentLocation`，`range` 是本次读取的字符/块范围，`locator` 与按 `offset` 读取同口径。与 `reader_context.visibleRange` 组合可精确读取当前可见页。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `blockRangeOf` | `src/host/modules/reading/block-offsets.ts:blockRangeOf` | 块范围换算为章节字符区间 |
| `blockIndexAtOffset` | `src/host/modules/reading/block-offsets.ts:blockIndexAtOffset` | 字符偏移反查块索引 |
| `nextBlockAtOffset` | `src/host/modules/reading/block-offsets.ts:nextBlockAtOffset` | 找到下一个仍有未读文本的块，分隔符空隙前进 |
| `blockOffsets` | `src/host/modules/reading/block-offsets.ts:blockOffsets` | 计算块起始偏移，与 `chapterText` 同口径 |
| `toolRead` | `src/host/modules/reading/tool-service.ts:toolRead` | 参数解析、互斥校验、截断与续读 |
| `reader_read` | `src/host/modules/reading/tools.ts:reader_read` | 工具 schema 与说明 |

## 约束与失败行为

`blockStart` 越界、负数、非整数，或 `blockEnd < blockStart` 时返回 `block-not-found`；`blockEnd` 超出末块时裁剪到末块。同时提供 `offset` 与块范围返回 `invalid-read`。`limit` 小于块范围时按字符截断：精确续读用 `nextOffset`；`nextBlock` 只指出下一个仍有未读文本的块，块内截断时可能重复该块已读部分。旧调用（只用 `chapter`/`offset`/`limit`）行为不变。视觉原版没有块，`visibleRange` 为 `null`，仍按页使用。

## 验收与测试

- 正常路径：块范围换算为章节字符区间，越界尾部裁剪到末块（`block_range_maps_blocks_to_character_offsets`）。
- 正常路径：`reader_read` 读 0-1 块返回两块文本、locator、`blockStart`/`blockEnd`，截断时给出 `nextBlock`，范围读完为 `null`（`reader_read_block_range_returns_locator_and_next_block`）。
- 边界：负数、反向或越界范围返回 `block-not-found`；与 `offset` 同时使用返回 `invalid-read`（`block_range_rejects_invalid_ranges`）。
- 边界：字符偏移落在分隔符或块边界时归入正确块（`block_index_at_offset_handles_separators_and_bounds`）。
- 边界：截断落在块间分隔符时 `nextBlock` 前进到下一块，不指回已读完的块（`next_block_advances_across_separator_gaps`、`reader_read_next_block_advances_when_the_limit_lands_on_a_separator`）。
