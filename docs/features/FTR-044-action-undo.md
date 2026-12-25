# 动作回执与撤销

- **ID：** FTR-044
- **名称：** 动作回执与撤销
- **状态：** active
- **代码：** `src/host/modules/actions/store.ts`（`addReceipt`、`listReceipts`、`markUndone`）；`src/shared/contracts/actions.ts`（`ReaderUndo`）；`src/host/api.ts`（`readerReceipts`、`recordReaderReceipt`）；`src/host/register-tools.ts`（回执）；`src/host/modules/notes/store.ts`（`restore`）；`src/host/modules/notes/files/store.ts`（`restore`）；`src/client/modules/reader/use-action-receipts.ts`；`src/client/modules/reader/ReaderPanelView.ts`（`ReaderPanelView`）；`src/client/modules/sidebar/SidebarReaderView.ts`（`SidebarReader`）；`src/host/modules/actions/service.ts`（`recentActionSummary`）
- **测试：** `tests/reader-actions.test.ts`；`tests/tools.test.ts`；`tests/note-files-regressions.test.ts`；`tests/note-files-recovery.test.ts`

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

`src/host/modules/actions/store.ts:addReceipt`；`src/host/modules/actions/store.ts:listReceipts`；`src/host/modules/actions/store.ts:markUndone`；`src/shared/contracts/actions.ts:ReaderUndo`；`src/host/api.ts:recordReaderReceipt`；`src/host/api.ts:readerReceipts`；`src/host/api.ts:setCompanionContext`；`src/host/modules/notes/store.ts:restore`；`src/host/modules/notes/files/store.ts:restore`；`src/host/modules/actions/service.ts:recentActionSummary`；`src/client/modules/reader/use-action-receipts.ts:useActionReceipts`；`src/client/modules/reader/ReaderBar.ts`、`src/client/modules/reader/ActionHistory.ts`（`ReaderBar`/`ActionHistory`）。

## 约束与失败行为

回执内存留10分钟，重启丢失；过期撤销报“回执不存在或已过期”；期间手动改同记录被快照覆盖。长笔记恢复须原文件名/id 未占用且同文档（同 `docId`，缺按 `.doc` 恢复，旧笔记按 `createdAt`）才改回 `fileName` 并先写历史；删除以笔记与历史移入隐藏回收为提交点：提交前失败完整回滚并报 `invalid-note`、无回执，回滚失败叠加到错误，隐藏状态由列表/创建前恢复并保护其历史（id 冲突见 FTR-025）；提交后历史垃圾清理失败仍成功、由列表回收；删除与列表/历史共用按书串行队列。撤销只恢复文件与正文；重建（含同毫秒）或冲突留现状。撤销须携带当前 `bookId`，Host 校验回执归属；缺失或不匹配报 `invalid-reader-action` 且不改数据。按书过滤。导航不写数据；其他写动作不新增。

## 验收与测试

- 正常（`reader_receipts_can_be_listed_and_marked_undone`）（`tools_read_bounded`）（`reader_note_list_includes_recent_actions`）；删除回滚保留笔记/历史（`note_file_remove_failure_rolls_back_note_and_history`）；删除提交后清理失败仍成功（`note_file_remove_commits_when_history_cleanup_fails`）；回滚失败可感知（`note_file_remove_rollback_failure_reports_undo_failure`）；部分历史清理不回滚（`note_file_remove_partial_history_cleanup_keeps_committed_state`）；错书或缺失书撤销被拒且数据不变（`reader_receipts_undo_matches_current_book`）。
