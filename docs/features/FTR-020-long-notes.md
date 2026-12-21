# 长笔记

- **ID：** FTR-020
- **名称：** 长笔记
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`；`src/host/api.ts`；`src/host/modules/library/service.ts`；`src/client/modules/notes/use-long-notes.ts`；`src/client/modules/notes/LongNotesView.ts`；`src/client/modules/markdown/DshMarkdown.ts`；`src/host/modules/notes/note-file-handlers.ts`（`createNoteFileHandlers`）；`src/host/modules/library/book.ts`（`scanLibrary`）；`src/client/modules/notes/note-resource.ts`（`parseNoteResource`、`buildNoteResource`）；`src/host/modules/notes/files/open.ts`（`externalOpenCommand`）
- **测试：** `tests/note-files.test.ts`；`tests/note-files-regressions.test.ts`；`tests/note-files-recovery.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/note-resource.test.ts`；`tests/data-corruption.test.ts`；`tests/tool-argument-safety.test.ts`

## 行为

存 `<library>/notes/`；仅不存在/空/只含插件条目时写标记供扫描跳过，否则 `notes-dir-conflict`；`.book.json` 记 `bookId`，`book.md` 整书余主题；front-matter 记 id、kind、标题、bookId、docId 与时间戳。

## 接口与代码映射

见“代码”字段。

## 约束与失败行为

无书库 `no-library`；`bookId` 合法；标题≤80、正文≤200000。`baseHash` 不符 `note-conflict`、整书重复 `note-exists`；读写按书串行。恢复占用 `note-exists`（见 FTR-025/088）；单条失败隔离；提交失败回滚 `invalid-note`。单本 `.book.json` 损坏报 `data-corrupt`，不建第二个目录。

## 验收与测试

- 正常（`note_file_create_and_list`）（`note_file_write_conflict_and_history`）（`note_file_book_note_and_remove`）（`note_file_concurrent_create_uses_distinct_names`）（`note_file_concurrent_write_conflicts_on_stale_hash`）（`note_file_restore_writes_when_name_free`）（`long_notes_refresh_updates_size_and_hash`）（`long_notes_focus_refresh_keeps_history_open`）（`note_resource_roundtrips_book_and_note`）。
- 边界（`note_file_title_sanitized`）（`note_file_reserved_name_with_extension_is_replaced`）（`note_file_restore_rejects_occupied_name`）（`note_file_restore_after_title_rename_keeps_single_id_and_history`）（`note_file_restore_rejects_name_occupied_after_title_rename`）（`note_file_restore_rejects_recreated_book_note`）（`note_file_restore_rejects_same_millisecond_recreated_book_note`）（`note_file_legacy_front_matter_keeps_history_and_restore`）（`note_file_recovers_doc_id_from_history_binding`）（`external_open_uses_shell_execute_on_windows`）（`note_file_orphan_history_not_bound_after_external_rebuild`）（`note_file_prunes_history_without_note`）（`note_file_history_doc_errors_isolated_from_list_read_remove`）（`note_file_remove_commits_when_history_cleanup_fails`）（`note_file_note_read_failure_keeps_history_and_recovers`）。
- 失败（`note_file_atomic_write_cleans_temp_after_failed_rename`）（`note_file_remove_rollback_failure_reports_undo_failure`）（`note_file_remove_concurrent_list_waits_and_keeps_history`）（`note_file_remove_partial_history_cleanup_keeps_committed_state`）（`long_note_undo_keeps_rewritten_note`）（`long_note_write_ignores_undeclared_note_id`）；单本归属损坏只隔离该书且原文件不变（`note_files_corrupt_book_meta_is_isolated_and_kept`）；用户 `notes/` 有内容时报 `notes-dir-conflict` 不写标记（`notes_dir_with_user_files_is_not_taken_over`）。
