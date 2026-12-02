# 阅读感知

- **ID：** FTR-038
- **名称：** 阅读感知
- **状态：** active
- **代码：** `src/client/modules/reader/use-reading-progress.ts`（`useReadingProgress`）；`src/client/modules/sidebar/SidebarReaderView.ts`（`SidebarReader`）；`src/host/api.ts`（`setCompanionContext`）；`src/host/modules/companion/context.ts`（`buildCompanionContext`）；`src/host/modules/companion/service.ts`（`setCompanionContext`、`ensureSessionReading`）；`src/host/modules/companion/reading-context.ts`（`createReadingContextWriter`、`hydratedReading`）；`src/host/modules/reading/tool-service.ts`（`toolContext`）；`src/shared/contracts/companion.ts`（`ReadingContextSource`、`CompanionReadingRecord`、`normalizeReadingView`）
- **测试：** `tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

阅读器把可见范围写入会话上下文：分页记录 `pageStart`/`pageEnd`/`pageTotal`，滚动记录 `chapterIndex`/`chapterTotal`；有选区时记录文字与块/字符偏移。主阅读页和侧栏都会更新。

系统提示带上查看范围、600 字以内的选中文字、来源与更新时间。`reader_context` 返回裁剪后的 `view`：`visibleBlocks` 由 `visible` 替代，`selection` 只留 300 字预览并标记 `selectionTruncated`，其余位置字段保留；同时返回 `readingSource` 与 `readingUpdatedAt`：主阅读/侧栏实时同步为 `live`，按 sessions 映射补建且无进度为 `session`，按保存进度补建为 `progress`；没有可见范围时 `view` 为 `null`。选区只保存在 Host 内存，不写入进度或笔记文件。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `setCompanionContext` | `src/host/api.ts:setCompanionContext` | 接收并保存会话的可见范围与选区 |
| `buildCompanionContext` | `src/host/modules/companion/context.ts:buildCompanionContext` | 生成查看范围、选区、来源与更新时间说明 |
| `createReadingContextWriter` / `hydratedReading` | `src/host/modules/companion/reading-context.ts:createReadingContextWriter` | 写入上下文；从 sessions/progress 推导来源与时间 |
| `ensureSessionReading` | `src/host/modules/companion/service.ts:ensureSessionReading` | 按 sessions/progress 补建并标记来源 |
| `normalizeReadingView` | `src/shared/contracts/companion.ts:normalizeReadingView` | 校验页范围、章节、选区与偏移并截断选区 |
| `toolContext` | `src/host/modules/reading/tool-service.ts:toolContext` | 在 `reader_context` 结果中返回裁剪后的 `view`、`readingSource` 与 `readingUpdatedAt` |
| `useReadingProgress` | `src/client/modules/reader/use-reading-progress.ts:useReadingProgress` | 主阅读页计算并发布可见范围/选区 |
| `SidebarReader` | `src/client/modules/sidebar/SidebarReaderView.ts:SidebarReader` | 侧栏阅读发布当前页范围 |

## 约束与失败行为

可见范围依赖分页测量，测量前可能为空；滚动模式只记录章节位置。选区只来自主阅读页，超 4000 字截断，系统提示再截到 600 字。切换书籍、翻章或清除选区会更新或清空 `view`；Host 重启后选区不恢复。`view` 只属于一本书：切到新书而无可见范围时为空，不沿用上一本书的页范围或选区。补建来源保留 sessions/progress 的 `updatedAt`；`live` 在每次同步时刷新，刷新最近动作不会把补建来源改成 `live`。

## 验收与测试

- 正常路径：分页范围、章节、选区与偏移被规范化并从 `reader_context` 返回，`readingSource=live` 且提示带来源与更新时间；视图内选区截到 4000 字，工具输出截到 300 字并标记 `selectionTruncated`（`reading_view_is_normalized_and_available_from_tool_context`）。
- 正常路径：没有打开阅读界面时按 sessions+进度补建当前书，`readingSource=progress` 并保留进度更新时间（`tool_context_hydrates_session_mapping_without_opening_reader`）。
- 边界：只有 sessions 映射时补建为 `session`（`reading_context_marks_session_source_without_progress`）。
- 边界：切换书籍后新书无可见范围时，不返回上一本书的页范围与选区（`reading_view_is_dropped_when_the_session_switches_book`）。
