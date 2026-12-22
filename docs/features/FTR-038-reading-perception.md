# 阅读感知

- **ID：** FTR-038
- **名称：** 阅读感知
- **状态：** active
- **代码：** `src/client/modules/reader/use-reading-progress.ts`（`useReadingProgress`）；`src/client/modules/sidebar/SidebarReaderView.ts`（`SidebarReader`）；`src/host/api.ts`（`setCompanionContext`）；`src/host/modules/companion/context.ts`（`buildCompanionContext`）；`src/host/modules/companion/service.ts`（`setCompanionContext`、`ensureSessionReading`）；`src/host/modules/companion/reading-context.ts`（`createReadingContextWriter`、`RELEASED_SESSION_LIMIT`、`hydratedReading`）；`src/host/modules/reading/tool-service.ts`（`toolContext`）；`src/shared/contracts/companion.ts`（`normalizeReadingView`）
- **测试：** `tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/reader-context.test.ts`；`tests/reading-context-generations.test.ts`

## 行为

分页记 `pageStart`/`pageEnd`/`pageTotal`，滚动记 `chapterIndex`/`chapterTotal`，选区记偏移。

提示带范围/选区/时间。`reader_context` 裁剪 `view`：`visibleBlocks` 换 `visible`，`selection` 留 300 字标 `selectionTruncated`；`readingSource`/`readingUpdatedAt` 取 `live`/`session`/`progress`，无范围 `null`；选区仅内存。

## 接口与代码映射

见「代码」字段。

## 约束与失败行为

范围可空，滚动只记章。选区截 4000 字、提示 600 字。切书/翻章/清除选区或清空 `view`，重启不恢复；`view` 只属一书，切书不沿用旧范围/选区。补建保留 `updatedAt`，`live` 不改来源。同会话写入串行，旧请求不覆盖新位置；刷新重读最新位置、跳过换书或过期快照；换书/重绑/打开/`refresh` 重建，进度与翻章不重建。写入按会话代次准入：解绑、改绑、清空会话换届并丢上下文，入队捕获代次、执行比对，对不上按丢弃返回当前长度；代次单调不复用，释放到重绑前均丢弃，改绑记归属，此后只认该书；补建与首次写入按 sessions 映射认领归属。条目上限 200，只回收无排队条目，回收后按新代次重开。

## 验收与测试

- 返回范围/章节/选区/偏移与 `live`；视图 4000、工具 300 字（`reading_view_is_normalized_and_available_from_tool_context`）。
- 按 sessions+进度补建 `progress` 并保留时间（`tool_context_hydrates_session_mapping_without_opening_reader`）。
- 仅映射补建 `session`（`reading_context_marks_session_source_without_progress`）。
- 切书后不返回旧书范围/选区（`reading_view_is_dropped_when_the_session_switches_book`）。
- 并发：同会话写入串行，旧请求不覆盖新位置（`companion_context_writes_are_serialized_per_session`）。
- 换书/重绑/`refresh` 重建；重开/`open` 刷新旧笔记（`companion_context_rebuilds_and_awaits_notes_memory_on_book_change`、`companion_context_explicit_refresh_rebuilds_same_book`、`reopening_a_book_refreshes_stale_notes_context`、`opening_a_book_refreshes_stale_notes_context`）。
- 刷新不覆盖新位置/新章；翻章不重建（`companion_context_refresh_does_not_overwrite_newer_live_reading`、`companion_context_refresh_keeps_latest_chapter_of_same_book`、`opening_a_book_notifies_once_and_chapters_do_not_rebuild`）。
- 改绑后旧书迟到写入被丢弃、新书写入生效（`rebinding_a_session_drops_writes_queued_for_the_previous_book`）。
- 空白会话清理后迟到写入不复活上下文（`blank_session_cleanup_drops_writes_queued_before_it`）。
- 释放有上限：旧会话迟到写入被丢弃、排队合法写入不误丢、改绑后晚入队请求被丢弃（`released_generations_stay_bounded_and_still_drop_late_writes`、`recycling_generations_keeps_queued_writes`、`writes_enqueued_after_a_rebind_keep_the_new_book`）。
- 改绑两次后更早的书与无 reading 的旧书请求被丢弃（`rebinding_twice_drops_writes_of_every_earlier_book`、`rebinding_without_a_reading_still_drops_the_previous_books_write`）。
- 补建/首写认领 sessions 归属，旧书迟到写入被拒（`backfill_claims_the_session_owner`、`first_write_claims_the_owner`）。
