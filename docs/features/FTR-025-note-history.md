# 笔记历史

- **ID：** FTR-025
- **名称：** 笔记历史
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`（`listHistory`、`readHistory`、`restoreHistory`、`removeHistory`、`clearHistory`）；`src/host/modules/notes/files/history.ts`（`writeHistory`）；`src/host/modules/notes/files/snapshots.ts`（`snapshotMatches`）；`src/host/modules/notes/files/recovery.ts`（`recoverHiddenNotes`、`reclaimHistoryGarbage`）；`src/host/modules/notes/note-file-handlers.ts`（`handleNoteFiles`）；`src/client/modules/notes/use-long-notes.ts`；`src/client/modules/notes/LongNotesView.ts`
- **测试：** `tests/note-history.test.ts`；`tests/note-history-safety.test.ts`；`tests/note-files-regressions.test.ts`；`tests/note-files-recovery.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

覆盖前存 `.history/<id>/<ts>-<rand>.md`≤10，`.doc` 绑 `docId`；有 `docId` 只认同 `docId` 快照，缺残留隐藏，新快照缺/错按当前代次补齐；无 `docId` 按 `.doc`/身份或 legacy 恢复。预览显时间/字符数；恢复先快照再写回，删/清只删快照。旧代次暂存 `.stale-*`，新代提交后标 `.committed` 回收，失败不回滚，提交前回滚。

## 接口与代码映射

`src/host/modules/notes/files/store.ts:listHistory`。

## 约束与失败行为

id 限 `<数字>-<十六进制>.md`；`note-not-found`/`history-not-found`/`invalid-history`/`invalid-note`，非法 `.doc`/快照不删历史。`maxHistory`10，同毫秒单调。非法 `bookId` 公开方法异步拒绝 `invalid-book`。删除回滚报 `invalid-note`，失败消息含“回滚失败：…”带 AggregateError cause；提交后清理失败仍成功。列表恢复隐藏 `.removing-*` 笔记/历史，保护待恢复项；`.removing-*`/`.stale-*` 脱离活跃id回收，仅留待恢复项/未提交旧代次。

## 验收与测试

- 正常（`note_history_list_read_restore`）（`note_history_remove_and_clear`）（`note_history_cleared_when_note_removed`）。
- 边界（`note_history_rejects_invalid_id_and_missing_note`）（`note_history_respects_max_history`）（`note_history_same_millisecond_keeps_write_order`）（`history_request_is_ignored_after_switching_notes`）（`note_history_concurrent_restore_is_serialized`）（`note_history_book_note_isolated_after_recreate`）（`note_history_bound_read_errors_propagate`）（`note_history_invalid_doc_marker_blocks_history_and_keeps_dir`）（`note_history_writes_doc_marker_atomically`）（`note_file_doc_read_failure_recovery_keeps_history_and_doc_id`）（`note_file_snapshot_read_failure_keeps_history_and_recovers`）（`note_history_doc_atomic_write_failure_keeps_original_doc`）（`note_file_legacy_history_rejects_same_id_new_note`）（`note_history_new_doc_cleanup_failure_keeps_old_history_isolated`）（`note_history_hides_residual_old_snapshots_in_current_dir`）（`note_history_legacy_skips_snapshot_removed_during_scan`）（`note_history_missing_doc_id_residual_snapshot_is_hidden`）（`note_history_new_snapshot_normalizes_missing_doc_id`）（`note_file_invalid_book_id_rejects_asynchronously`）（`note_history_partial_old_cleanup_keeps_new_history_and_reclaims_garbage`）（`note_history_rollback_failure_marks_error_and_preserves_old_snapshots`）（`note_file_reused_book_id_reclaims_committed_history_garbage`）。
- 回滚恢复（`note_file_remove_rollback_recovers_hidden_note_and_keeps_history`）（`note_file_remove_rollback_restores_hidden_history`）（`note_file_pending_hidden_note_keeps_history_until_recovered`）。
