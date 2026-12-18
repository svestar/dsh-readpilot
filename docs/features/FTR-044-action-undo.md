# 动作回执与撤销

- **ID：** FTR-044
- **名称：** 动作回执与撤销
- **状态：** active
- **代码：** `src/host/modules/actions/store.ts`（`addReceipt`、`listReceipts`、`markUndone`）；`src/shared/contracts/actions.ts`（`ReaderUndo`）；`src/host/api.ts`（`readerReceipts`、`recordReaderReceipt`）；`src/host/register-tools.ts`（回执）；`src/host/modules/notes/store.ts`（`restore`）；`src/host/modules/notes/files/store.ts`（`restore`）；`src/client/modules/reader/use-action-receipts.ts`；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）；`src/client/modules/sidebar/SidebarReaderView.ts`（`SidebarReader`）；`src/host/modules/actions/service.ts`（`recentActionSummary`）
- **测试：** `tests/reader-actions.test.ts`；`tests/tools.test.ts`；`tests/note-files-regressions.test.ts`

## 行为

写类 Agent 动作在 Host 生成回执：批注增/重写/删、书签新增、自动应用/删除长笔记、改标签/阅读状态。回执含 `id`/类型/书名/摘要/创建时间/`undoable`/撤销描述；`reader_goto`/`reader_open_panel` 不进撤销历史。

“操作历史”无角标/未读数。主阅读器用抽屉、侧栏用弹窗列当前书最近回执（FTR-080）；可撤销项带“撤销”按钮，无提示。撤销按类型：

- 新增批注 → 删除该批注；
- 重写/删除批注 → 恢复操作前的完整记录（同一 noteId）；
- 自动应用的长笔记写入 → 恢复旧正文；新建长笔记 → 删除新文件；
- 删除长笔记 → 恢复原 `fileName`/标题/正文/id（重建不算；历史随删除清理）；
- 标签/状态 → 写回操作前的值。

撤销成功排入 `notesRefresh`/`libraryRefresh`；撤销不生成新回执。最多 50 条当前书回执（FTR-085）。Agent 侧：`reader_context.recentActions` 与 `reader_note list.recentActions` 返回 `status: applied|undone_by_user`；伴读 `<recent_agent_actions>` 带最近 5 条并注明“用户已撤销不是工具失败”。记录缺失先看状态，别推断失败。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `addReceipt` / `listReceipts` | `src/host/modules/actions/store.ts:addReceipt`；`src/host/modules/actions/store.ts:listReceipts` | 内存回执，TTL 10 分钟/上限 100 |
| `ReaderUndo` | `src/shared/contracts/actions.ts:ReaderUndo` | deleteNote/restoreNote/restoreNoteFile/deleteNoteFile/setTags/setStatus |
| `recordReaderReceipt` | `src/host/api.ts:recordReaderReceipt` | 工具写操作后记回执 |
| `readerReceipts` | `src/host/api.ts:readerReceipts` | 客户端 `list` 与 `undo` |
| `NotesStore.restore` | `src/host/modules/notes/store.ts:restore` | 按原 id 恢复批注记录 |
| `NoteFileStore.restore` | `src/host/modules/notes/files/store.ts:restore` | 按原文件名恢复长笔记 |
| `recentActionSummary` | `src/host/modules/actions/service.ts:recentActionSummary` | 向 `reader_context`/`reader_note list` 提供动作状态 |
| `setCompanionContext` | `src/host/api.ts:setCompanionContext` | 写 `<recent_agent_actions>` |
| `useActionReceipts` | `src/client/modules/reader/use-action-receipts.ts:useActionReceipts` | 轮询/撤销/刷新 |
| `ReaderBar` / `ActionHistory` | `src/client/modules/reader/ReaderBar.ts`；`src/client/modules/reader/ActionHistory.ts` | 操作历史入口与列表（主阅读器抽屉） |

## 约束与失败行为

回执内存留10分钟，重启丢失；过期撤销报“回执不存在或已过期”；期间手动改同记录被快照覆盖。长笔记恢复须原文件名/id 未占用且同文档（同 `docId`，缺按 `.doc` 恢复，旧笔记按 `createdAt`）才改回 `fileName` 并先写历史；删除两阶段可回滚，失败恢复原状并报 `invalid-note`、无回执；撤销只恢复文件与正文；重建（含同毫秒）或冲突留现状。按书过滤。导航不写数据；其他写动作不新增。

## 验收与测试

- 正常（`reader_receipts_can_be_listed_and_marked_undone`）（`tools_read_bounded`）（`reader_note_list_includes_recent_actions`）；删除回滚保留笔记/历史（`note_file_remove_failure_rolls_back_note_and_history`）；历史清理失败保留笔记（`note_file_remove_keeps_note_when_history_cleanup_fails`）。
