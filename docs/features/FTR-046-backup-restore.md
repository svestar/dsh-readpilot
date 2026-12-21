# 备份与覆盖恢复

- **ID：** FTR-046
- **名称：** 备份与覆盖恢复
- **状态：** active
- **代码：** `src/host/modules/backup/index.ts`（`exportBackup`、`restoreBackup`）；`src/host/api.ts`（`backupExport`、`backupRestore`）；`src/client/modules/library/panels.ts`（`BackupPanel`、`Setup`）；`src/client/modules/library/use-library-actions.ts`（`backupExport`、`backupRestore`）
- **测试：** `tests/backup.test.ts`；`tests/backup-settings.test.ts`；`tests/backup-archive-safety.test.ts`；`tests/data-corruption.test.ts`；`tests/library-duplicate-relation.test.ts`

## 行为

导出到 `$DSH_HOME/dsh-readpilot/backups/`；manifest 记版本/时间/每书 `bookId`/`contentKey`/书名/格式；含批注、长笔记、提示词、记忆、角色卡、进度、标签、伴读设置；原书、`settings.json`、workspaceId、会话、缓存、回执、旧 `memory/role.md`、`.history/role/` 不入。

“覆盖恢复”按 `contentKey` 匹配；旧采样键回退旧算法，候选限全文哈希、跳过副本，唯一候选迁移、多候选记 `ambiguous`；`bookId` 权威重映射。匹配书覆盖批注、长笔记（改写 `.book.json`/frontmatter 的 bookId、sourcePath）、进度、标签/状态/评分、记忆、角色卡（含历史）、伴读设置；非法值留当前、未匹配与已绑定会话保留。备份内损坏条目跳过并记入 `failed`。

缺书跳过、独有书不变；副本释放 `duplicateOf` 仍按旧键匹配；全局提示词、reader 记忆、全局角色与伴读开关按备份覆盖；无 `presets.json` 保留预设。

## 接口与代码映射

见“代码”。

## 约束与失败行为

备份限绝对路径，恢复只写目标库；zip 条目按段校验，空段、`..`、绝对路径、反斜杠、盘符被拒，限大小/版本。恢复前导出快照，失败回滚留路径。目标 `progress.json`/`library-meta.json` 严格读，损坏时写入前 `data-corrupt` 中止、不写空对象，回滚同规则。`notes/` 归属同 FTR-020；冲突时跳过长笔记恢复。

## 验收与测试

- 匹配、缺书与副本（`backup_restore_overwrites_matched_book_on_another_path`）（`backup_restore_matches_epub_full_content_key`）（`backup_restore_skips_books_missing_from_target_library`）（`backup_restore_matches_copy_after_primary_file_deleted`）。
- 旧键回退（`backup_restore_matches_legacy_sampled_epub_content_key`）（`backup_restore_matches_legacy_sampled_text_content_key`）；多候选（`backup_restore_skips_ambiguous_legacy_text_key_candidates`）；歧义回报（`backup_panel_reports_ambiguous_restore_results`）。
- 回滚与迁移（`backup_restore_overwrites_target_data_and_snapshot_can_roll_back`）（`backup_restore_migrates_presets_memory_and_companion`）（`backup_restore_migrates_legacy_companion_settings`）（`backup_restore_ignores_invalid_companion_fields_and_keeps_other_settings`）。
- 排除、损坏与上限（`backup_skips_legacy_memory_role_files`）（`backup_archive_rejects_oversized_uncompressed_entry`）（`backup_panel_resets_confirmation_when_paths_change`）（`setup_syncs_path_when_library_dir_changes_after_restore`）（`backup_restore_rejects_corrupt_progress_before_writing`）（`backup_restore_rejects_corrupt_library_meta_before_writing`）（`backup_restore_skips_corrupt_short_notes_and_reports_failure`）（`backup_restore_skips_corrupt_long_note_meta_and_reports_failure`）。
- 写入排队（`backup_restore_serializes_settings_writes_behind_queue`）（`backup_restore_progress_write_shares_queue_with_saving_progress`）（`backup_restore_presets_write_shares_prompt_queue`）（`backup_restore_short_notes_write_shares_note_queue`）（`backup_restore_long_notes_write_shares_book_queue`）。
- 路径与目录（`backup_archive_allows_double_dot_inside_name_and_rejects_traversal`）（`backup_restore_accepts_long_note_dir_name_with_double_dot`）（`backup_restore_keeps_user_notes_directory_scannable`）（`backup_restore_adopts_empty_notes_dir`）。
