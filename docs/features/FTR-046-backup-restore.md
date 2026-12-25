# 备份与覆盖恢复

- **ID：** FTR-046
- **名称：** 备份与覆盖恢复
- **状态：** active
- **代码：** `src/host/modules/backup/index.ts`；`src/host/api.ts`
- **测试：** `tests/backup.test.ts`；`tests/backup-settings.test.ts`；`tests/backup-archive-safety.test.ts`；`tests/data-corruption.test.ts`；`tests/backup-restore-corruption.test.ts`；`tests/library-duplicate-relation.test.ts`；`tests/backup-notes-link.test.ts`；`tests/backup-router-context.test.ts`

## 行为

写 `backups/`；manifest 记版本与书/内容键；含批注/长笔记/提示词/记忆/角色/进度/标签；不含原书、设置、会话与旧 role。

按 contentKey 匹配；旧键限全文哈希、跳过副本，唯一迁移、多则 ambiguous，重映射 bookId。覆盖批注、长笔记、进度、标签/状态/评分、记忆、角色、伴读/提示词；非法留当前，缺 presets.json 留预设；缺书跳过，副本释放 duplicateOf 走旧键匹配。

恢复落盘并切换书库后刷新角色、笔记、记忆与伴读上下文；生产 router 与 facade 走同一路径。

## 接口与代码映射

见代码。

## 约束与失败行为

仅绝对路径/限目标库；zip 限大小/版本、拒 ../绝对/反斜杠/盘符；失败回滚快照。进度/元信息/伴读/批注预检结构，类型错 data-corrupt 中止（旧 false 合法）；损坏批注跳过；.book.json 无归属/非法 bookId 跳过长笔记且不清目标。队列；notes/ 见 FTR-020；链接根不导出接管，入队及删写前重查根与目标在库内。

## 验收与测试

- （`backup_restore_overwrites_matched_book_on_another_path`）、（`backup_restore_matches_epub_full_content_key`）、（`backup_restore_skips_books_missing_from_target_library`）、（`backup_restore_matches_copy_after_primary_file_deleted`）、（`backup_panel_reports_ambiguous_restore_results`）。
- （`backup_restore_overwrites_target_data_and_snapshot_can_roll_back`）、（`backup_restore_migrates_presets_memory_and_companion`）、（`backup_restore_migrates_legacy_companion_settings`）、（`backup_restore_ignores_invalid_companion_fields_and_keeps_other_settings`）。
- （`backup_skips_legacy_memory_role_files`）、（`backup_archive_rejects_oversized_uncompressed_entry`）、（`backup_panel_resets_confirmation_when_paths_change`）、（`setup_syncs_path_when_library_dir_changes_after_restore`）、（`backup_restore_rejects_corrupt_progress_before_writing`）、（`backup_restore_rejects_corrupt_library_meta_before_writing`）、（`backup_restore_rejects_corrupt_companion`）、（`backup_restore_skips_corrupt_short_notes_and_reports_failure`）、（`backup_restore_skips_corrupt_long_note_meta_and_reports_failure`）、（`backup_restore_keeps_notes_on_bad_schema`）、（`backup_restore_keeps_long_notes_on_bad_meta`）。
- （`backup_restore_reports_long_note_group_without_book_meta`）、（`backup_restore_keeps_notes_on_invalid_records`）、（`backup_restore_rejects_target_files_with_wrong_root_type`）、（`backup_restore_reports_long_note_with_invalid_book_id`）、（`backup_restore_keeps_notes_on_invalid_record_fields`）、（`backup_restore_rejects_invalid_nested_companion_shape`）、（`backup_restore_accepts_legacy_note_shapes`）、（`backup_restore_accepts_legacy_boolean_role_source_in_target`）、（`backup_restore_rejects_bad_note`）。
- （`backup_archive_allows_double_dot_inside_name_and_rejects_traversal`）、（`backup_restore_accepts_long_note_dir_name_with_double_dot`）、（`backup_restore_keeps_user_notes_directory_scannable`）、（`backup_restore_adopts_empty_notes_dir`）、（`backup_restore_does_not_follow_linked_notes_root`）、（`backup_restore_rechecks_notes_root_after_queue_wait`）。
- 正常路径：经 router 恢复后刷新提示词上下文（`backup_restore_through_router_refreshes_prompt_contexts`）。
