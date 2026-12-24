# 备份与覆盖恢复

- **ID：** FTR-046
- **名称：** 备份与覆盖恢复
- **状态：** active
- **代码：** `src/host/modules/backup/index.ts`（`exportBackup`、`restoreBackup`）；`src/host/api.ts`
- **测试：** `tests/backup.test.ts`；`tests/backup-settings.test.ts`；`tests/backup-archive-safety.test.ts`；`tests/data-corruption.test.ts`；`tests/backup-restore-corruption.test.ts`；`tests/library-duplicate-relation.test.ts`；`tests/backup-notes-link.test.ts`

## 行为

写 `backups/`；manifest 记版本与 `bookId`/`contentKey`；含批注/长笔记/提示词/记忆/角色/进度/标签；原书、`settings.json`、workspaceId、会话、旧 role 记忆不入。

按 `contentKey` 匹配；旧键限全文哈希、跳过副本，唯一迁移、多则 ambiguous；重映射 `bookId`。覆盖批注、长笔记重映射、进度、标签/状态/评分、记忆、角色、伴读/提示词；非法留当前，无 `presets.json` 留预设；缺书跳过、独有不变，副本释放 `duplicateOf` 走旧键匹配。

## 接口与代码映射

见代码。

## 约束与失败行为

仅绝对路径、只写目标库；zip 拒 `..`/绝对/反斜杠/盘符并限大小/版本；失败回滚快照。进度/元信息/伴读/批注先预检结构，类型错 `data-corrupt` 先中止（旧 false 合法）；损坏批注跳过该书；`.book.json` 无归属/非法 `bookId` 整项跳过长笔记且不清目标。复用存储队列；`notes/` 归属见 FTR-020；链接/联接根不导出、不接管。

## 验收与测试

- 匹配：`backup_restore_overwrites_matched_book_on_another_path`、`backup_restore_matches_epub_full_content_key`、`backup_restore_skips_books_missing_from_target_library`、`backup_restore_matches_copy_after_primary_file_deleted`、`backup_restore_matches_legacy_sampled_epub_content_key`、`backup_restore_matches_legacy_sampled_text_content_key`、`backup_restore_skips_ambiguous_legacy_text_key_candidates`、`backup_panel_reports_ambiguous_restore_results`。
- 回滚：`backup_restore_overwrites_target_data_and_snapshot_can_roll_back`、`backup_restore_migrates_presets_memory_and_companion`、`backup_restore_migrates_legacy_companion_settings`、`backup_restore_ignores_invalid_companion_fields_and_keeps_other_settings`。
- 损坏排除：`backup_skips_legacy_memory_role_files`、`backup_archive_rejects_oversized_uncompressed_entry`、`backup_panel_resets_confirmation_when_paths_change`、`setup_syncs_path_when_library_dir_changes_after_restore`、`backup_restore_rejects_corrupt_progress_before_writing`、`backup_restore_rejects_corrupt_library_meta_before_writing`、`backup_restore_rejects_corrupt_companion`、`backup_restore_skips_corrupt_short_notes_and_reports_failure`、`backup_restore_skips_corrupt_long_note_meta_and_reports_failure`、`backup_restore_keeps_notes_on_bad_schema`、`backup_restore_keeps_long_notes_on_bad_meta`。
- 结构：`backup_restore_reports_long_note_group_without_book_meta`、`backup_restore_keeps_notes_on_invalid_records`、`backup_restore_rejects_target_files_with_wrong_root_type`、`backup_restore_reports_long_note_with_invalid_book_id`、`backup_restore_keeps_notes_on_invalid_record_fields`、`backup_restore_rejects_invalid_nested_companion_shape`、`backup_restore_accepts_legacy_note_shapes`、`backup_restore_accepts_legacy_boolean_role_source_in_target`、`backup_restore_rejects_bad_note`。
- 路径：`backup_archive_allows_double_dot_inside_name_and_rejects_traversal`、`backup_restore_accepts_long_note_dir_name_with_double_dot`、`backup_restore_keeps_user_notes_directory_scannable`、`backup_restore_adopts_empty_notes_dir`；链接根不跟随（`backup_restore_does_not_follow_linked_notes_root`）。
