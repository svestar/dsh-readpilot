# 笔记历史

- **ID：** FTR-025
- **名称：** 笔记历史
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`；`src/host/modules/notes/files/history.ts`；`src/host/modules/notes/files/snapshots.ts`；`src/host/modules/notes/files/recovery.ts`；`src/host/modules/notes/files/migrate.ts`；`src/host/modules/notes/files/gc.ts`；`src/host/modules/notes/note-file-handlers.ts`；`src/client/modules/notes/use-long-notes.ts`；`src/client/modules/notes/LongNotesView.ts`
- **测试：** `tests/note-history.test.ts`；`tests/note-history-safety.test.ts`；`tests/note-files-regressions.test.ts`；`tests/note-files-recovery.test.ts`；`tests/note-hardening.test.ts`；`tests/note-migrate.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

覆盖前存快照≤10，`.doc`绑`docId`；缺残留隐藏；快照仅改顶层`docId`行并保留格式与`--- `；无`docId`用`.doc`/身份恢复。冲突迁移先暂存新历史再原子写，全成才发布；失败保留隐藏与旧历史可重试。缺`docId`旧快照隐藏保留，迁移/待恢复失败随旧历史保留，稳定后补该行可恢复。

## 接口与代码映射

`src/host/modules/notes/files/store.ts:listHistory`。

## 约束与失败行为

id限<数字>-<hex>.md；非法不删；删回滚报`invalid-note`带AggregateError；待恢复跳过GC；stale多/不明不删。

## 验收与测试

- （`note_history_list_read_restore`）（`note_history_remove_and_clear`）（`note_history_cleared_when_note_removed`）。
- （`note_history_rejects_invalid_id_and_missing_note`）（`note_history_respects_max_history`）（`note_history_same_millisecond_keeps_write_order`）（`history_request_is_ignored_after_switching_notes`）（`note_history_concurrent_restore_is_serialized`）（`note_history_book_note_isolated_after_recreate`）（`note_history_bound_read_errors_propagate`）（`note_history_invalid_doc_marker_blocks_history_and_keeps_dir`）（`note_history_writes_doc_marker_atomically`）（`note_file_doc_read_failure_recovery_keeps_history_and_doc_id`）（`note_file_snapshot_read_failure_keeps_history_and_recovers`）（`note_history_doc_atomic_write_failure_keeps_original_doc`）（`note_file_legacy_history_rejects_same_id_new_note`）（`note_history_new_doc_cleanup_failure_keeps_old_history_isolated`）（`note_history_hides_residual_old_snapshots_in_current_dir`）（`note_history_legacy_skips_snapshot_removed_during_scan`）（`note_history_missing_doc_id_residual_snapshot_is_hidden`）（`note_history_new_snapshot_normalizes_missing_doc_id`）（`note_file_invalid_book_id_rejects_asynchronously`）（`note_history_partial_old_cleanup_keeps_new_history_and_reclaims_garbage`）（`note_history_rollback_failure_marks_error_and_preserves_old_snapshots`）（`note_file_reused_book_id_reclaims_committed_history_garbage`）（`note_gc_keeps_dirs`）（`note_legacy_snapshot_kept`）（`note_snapshot_fields`）（`note_fm_nested`）（`note_fm_trailing`）（`note_mig_snapshot`）（`note_mig_dir`）（`note_mig_publish`）（`note_mig_restore`）（`note_mig_stale`）（`note_mig_multi`）（`note_mig_unknown`）（`note_mig_doc`）（`note_mig_atomic`）。
- （`note_file_remove_rollback_recovers_hidden_note_and_keeps_history`）（`note_file_remove_rollback_restores_hidden_history`）（`note_file_pending_hidden_note_keeps_history_until_recovered`）（`note_hidden_keeps_history`）（`note_recovery_unique_ids`）。
