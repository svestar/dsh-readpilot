# 阅读感知

- **ID：** FTR-038
- **名称：** 阅读感知
- **状态：** active
- **代码：** `src/client/modules/reader/use-reading-progress.ts`（`useReadingProgress`）；`src/client/modules/sidebar/SidebarReaderView.ts`（`SidebarReader`）；`src/host/api.ts`（`setCompanionContext`）；`src/host/modules/companion/context.ts`（`buildCompanionContext`）；`src/host/modules/companion/service.ts`（`setCompanionContext`、`ensureSessionReading`）；`src/host/modules/companion/reading-context.ts`（`createReadingContextWriter`、`hydratedReading`）；`src/host/modules/reading/tool-service.ts`（`toolContext`）；`src/shared/contracts/companion.ts`（`ReadingContextSource`、`CompanionReadingRecord`、`normalizeReadingView`）
- **测试：** `tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/reader-context.test.ts`

## 行为

分页记 `pageStart`/`pageEnd`/`pageTotal`，滚动记 `chapterIndex`/`chapterTotal`，选区记偏移。

提示带范围/选区/时间。`reader_context` 裁剪 `view`：`visibleBlocks` 换 `visible`，`selection` 留 300 字标 `selectionTruncated`；`readingSource`/`readingUpdatedAt` 为 `live`/`session`/`progress`，无范围为 `null`；选区仅内存。

## 接口与代码映射

| 入口/符号 | 位置 |
|---|---|
| `setCompanionContext` | `src/host/api.ts:setCompanionContext` |
| `buildCompanionContext` | `src/host/modules/companion/context.ts:buildCompanionContext` |
| `createReadingContextWriter` / `hydratedReading` | `src/host/modules/companion/reading-context.ts:createReadingContextWriter` |
| `ensureSessionReading` | `src/host/modules/companion/service.ts:ensureSessionReading` |
| `normalizeReadingView` | `src/shared/contracts/companion.ts:normalizeReadingView` |
| `toolContext` | `src/host/modules/reading/tool-service.ts:toolContext` |
| `useReadingProgress` | `src/client/modules/reader/use-reading-progress.ts:useReadingProgress` |
| `SidebarReader` | `src/client/modules/sidebar/SidebarReaderView.ts:SidebarReader` |

## 约束与失败行为

范围可空；滚动只记章。选区截 4000 字、提示 600 字。切书/翻章/清除选区更新/清空 `view`，重启不恢复。`view` 只属一书：切书不沿用旧范围/选区。补建保留 `updatedAt`，`live` 不改来源。同会话写入串行，旧请求不覆盖新位置；刷新重读最新位置、跳过换书/过期快照；换书/重绑/打开/`refresh` 重建上下文，进度不重建；`open` 刷新一次，翻章不重建。

## 验收与测试

- 返回范围/章节/选区/偏移与 `live`；视图 4000 字、工具 300 字（`reading_view_is_normalized_and_available_from_tool_context`）。
- 按 sessions+进度补建为 `progress`，保留时间（`tool_context_hydrates_session_mapping_without_opening_reader`）。
- 仅 sessions 映射补建为 `session`（`reading_context_marks_session_source_without_progress`）。
- 切书后不返回旧书范围/选区（`reading_view_is_dropped_when_the_session_switches_book`）。
- 并发：同会话写入串行，旧请求不覆盖新位置（`companion_context_writes_are_serialized_per_session`）。
- 换书/重绑/`refresh` 重建上下文；重开/`open` 刷新旧笔记（`companion_context_rebuilds_and_awaits_notes_memory_on_book_change`、`companion_context_explicit_refresh_rebuilds_same_book`、`reopening_a_book_refreshes_stale_notes_context`、`opening_a_book_refreshes_stale_notes_context`）。
- 刷新不覆盖新位置/新章；翻章不重建（`companion_context_refresh_does_not_overwrite_newer_live_reading`、`companion_context_refresh_keeps_latest_chapter_of_same_book`、`opening_a_book_notifies_once_and_chapters_do_not_rebuild`）。
