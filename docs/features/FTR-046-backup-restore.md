# 备份与覆盖恢复

- **ID：** FTR-046
- **名称：** 备份与覆盖恢复
- **状态：** active
- **代码：** `src/host/modules/backup/index.ts`（`exportBackup`、`restoreBackup`）；`src/host/api.ts`
- **测试：** `tests/backup.test.ts`；`tests/backup-settings.test.ts`；`tests/backup-archive-safety.test.ts`；`tests/data-corruption.test.ts`；`tests/backup-restore-corruption.test.ts`；`tests/library-duplicate-relation.test.ts`

## 行为

写 `backups/`；manifest 记版本与 `bookId`/`contentKey`；含批注、长笔记、提示词、记忆、角色卡、进度、标签；原书、`settings.json`、workspaceId、会话与旧 role 记忆不入。

覆盖恢复按 `contentKey` 匹配，旧键回退限全文哈希、跳过副本，唯一候选迁移、多候选 ambiguous；`bookId` 重映射。匹配书覆盖批注、长笔记（改 bookId/sourcePath）、进度、标签/状态/评分、记忆、角色卡、伴读设置与提示词，非法值留当前，无 `presets.json` 留预设；缺书跳过、独有不变，副本释放 `duplicateOf` 走旧键匹配。

## 接口与代码映射

见代码。

## 约束与失败行为

限绝对路径、只写目标库；zip 条目校验 `..`/绝对/反斜杠/盘符，限大小/版本。失败回滚快照。进度、元信息、伴读设置预检结构字段（旧布尔 false 合法），批注先限原始形状后校验，类型错误仍 `data-corrupt`，写入前中止；损坏批注跳过该书，`.book.json` 缺归属/`bookId` 非法时整项跳过长笔记、不清目标。复用存储队列（ADR-021）。`notes/` 归属同 FTR-020。

## 验收与测试

- 匹配（`backup_restore_overwrites_matched_book_on_another_path`）（`backup_restore_matches_epub_full_content_key`）（`backup_restore_skips_books_missing_from_target_library`）（`backup_restore_matches_copy_after_primary_file_deleted`）。
- 旧键（`backup_restore_matches_legacy_sampled_epub_content_key`）（`backup_restore_matches_legacy_sampled_text_content_key`）（`backup_restore_skips_ambiguous_legacy_text_key_candidates`）（`backup_panel_reports_ambiguous_restore_results`）。
- 回滚（`backup_restore_overwrites_target_data_and_snapshot_can_roll_back`）（`backup_restore_migrates_presets_memory_and_companion`）（`backup_restore_migrates_legacy_companion_settings`）（`backup_restore_ignores_invalid_companion_fields_and_keeps_other_settings`）。
- 排除损坏（`backup_skips_legacy_memory_role_files`）（`backup_archive_rejects_oversized_uncompressed_entry`）（`backup_panel_resets_confirmation_when_paths_change`）（`setup_syncs_path_when_library_dir_changes_after_restore`）（`backup_restore_rejects_corrupt_progress_before_writing`）（`backup_restore_rejects_corrupt_library_meta_before_writing`）（`backup_restore_rejects_corrupt_companion`）（`backup_restore_skips_corrupt_short_notes_and_reports_failure`）（`backup_restore_skips_corrupt_long_note_meta_and_reports_failure`）（`backup_restore_keeps_notes_on_bad_schema`）（`backup_restore_keeps_long_notes_on_bad_meta`）。
- 结构（`backup_restore_reports_long_note_group_without_book_meta`）（`backup_restore_keeps_notes_on_invalid_records`）（`backup_restore_rejects_target_files_with_wrong_root_type`）（`backup_restore_reports_long_note_with_invalid_book_id`）（`backup_restore_keeps_notes_on_invalid_record_fields`）（`backup_restore_rejects_invalid_nested_companion_shape`）（`backup_restore_accepts_legacy_note_shapes`）（`backup_restore_accepts_legacy_boolean_role_source_in_target`）（`backup_restore_rejects_bad_note`）。
- 路径（`backup_archive_allows_double_dot_inside_name_and_rejects_traversal`）（`backup_restore_accepts_long_note_dir_name_with_double_dot`）（`backup_restore_keeps_user_notes_directory_scannable`）（`backup_restore_adopts_empty_notes_dir`）。
