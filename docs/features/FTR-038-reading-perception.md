# 阅读感知

- **ID：** FTR-038
- **名称：** 阅读感知
- **状态：** active
- **代码：** `src/client/modules/reader/use-reading-progress.ts`（`useReadingProgress`）；`src/client/modules/sidebar/SidebarReaderView.ts`（`SidebarReader`）；`src/host/api.ts`（`setCompanionContext`）；`src/host/modules/companion/context.ts`（`buildCompanionContext`）；`src/host/modules/companion/service.ts`（`setCompanionContext`、`ensureSessionReading`）；`src/host/modules/companion/reading-context.ts`（`createReadingContextWriter`、`hydratedReading`）；`src/host/modules/reading/tool-service.ts`（`toolContext`）；`src/shared/contracts/companion.ts`（`ReadingContextSource`、`CompanionReadingRecord`、`normalizeReadingView`）
- **测试：** `tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/reader-context.test.ts`

## 行为

范围写入上下文：分页记 `pageStart`/`pageEnd`/`pageTotal`，滚动记 `chapterIndex`/`chapterTotal`；选区记文字偏移；主/侧栏更新。

提示带范围/选区/来源时间。`reader_context` 返回裁剪 `view`：`visibleBlocks` 换 `visible`，`selection` 留 300 字标 `selectionTruncated`；返回 `readingSource`/`readingUpdatedAt`：实时 `live`，sessions 补建 `session`，进度补建 `progress`；无范围时 `view` 为 `null`。选区只存内存不落盘。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `setCompanionContext` | `src/host/api.ts:setCompanionContext` | 读 |
| `buildCompanionContext` | `src/host/modules/companion/context.ts:buildCompanionContext` | 生 |
| `createReadingContextWriter` / `hydratedReading` | `src/host/modules/companion/reading-context.ts:createReadingContextWriter` | 写 |
| `ensureSessionReading` | `src/host/modules/companion/service.ts:ensureSessionReading` | 补 |
| `normalizeReadingView` | `src/shared/contracts/companion.ts:normalizeReadingView` | 验 |
| `toolContext` | `src/host/modules/reading/tool-service.ts:toolContext` | 裁 |
| `useReadingProgress` | `src/client/modules/reader/use-reading-progress.ts:useReadingProgress` | 发 |
| `SidebarReader` | `src/client/modules/sidebar/SidebarReaderView.ts:SidebarReader` | 侧 |

## 约束与失败行为

范围依赖分页测量，可能为空；滚动只记章。选区来自主阅读，超 4000 字截断，提示截 600 字。切书/翻章/清除选区更新/清空 `view`；Host 重启不恢复。`view` 只属一本书：切新书无范围为空，不沿用旧书范围/选区。补建保留 `updatedAt`；`live` 刷新不改来源。同会话写入串行，旧请求不覆盖新位置；换书/重绑/打开/`refresh` 重建并等笔记/记忆上下文，进度更新不重建。

## 验收与测试

- `reader_context` 返回范围/章节/选区/偏移，`readingSource=live`，提示带来源/时间；视图 4000 字、工具 300 字并标 `selectionTruncated`（`reading_view_is_normalized_and_available_from_tool_context`）。
- 未开阅读器时按 sessions+进度补建当前书，`readingSource=progress` 保留时间（`tool_context_hydrates_session_mapping_without_opening_reader`）。
- 边界：只有 sessions 映射时补建为 `session`（`reading_context_marks_session_source_without_progress`）。
- 切书后新书无范围时，不返回旧书页范围与选区（`reading_view_is_dropped_when_the_session_switches_book`）。
- 并发：同会话写入串行，旧请求不覆盖新位置（`companion_context_writes_are_serialized_per_session`）。
- 换书/重绑/`refresh` 重建并等笔记/记忆上下文，重开同书与 `open` 刷新旧笔记（`companion_context_rebuilds_and_awaits_notes_memory_on_book_change`、`companion_context_explicit_refresh_rebuilds_same_book`、`reopening_a_book_refreshes_stale_notes_context`、`opening_a_book_refreshes_stale_notes_context`）。
