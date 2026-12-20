# 备份与覆盖恢复

- **ID：** FTR-046
- **名称：** 备份与覆盖恢复
- **状态：** active
- **代码：** `src/host/modules/backup/index.ts`（`exportBackup`、`restoreBackup`）；`src/host/api.ts`（`backupExport`、`backupRestore`）；`src/client/modules/library/panels.ts`（`BackupPanel`、`Setup`）；`src/client/modules/library/use-library-actions.ts`（`backupExport`、`backupRestore`）
- **测试：** `tests/backup.test.ts`；`tests/backup-settings.test.ts`；`tests/backup-archive-safety.test.ts`；`tests/library-duplicate-relation.test.ts`

## 行为

导出写 zip 到 `$DSH_HOME/dsh-readpilot/backups/`；manifest 记版本/时间/每书 `bookId`/`contentKey`/书名/格式；数据含批注、长笔记、提示词、记忆、角色卡、进度、标签与伴读设置；原书、`settings.json`、workspaceId、会话、缓存、回执与旧 `memory/role.md`、`.history/role/` 不入。

“覆盖恢复”按 `contentKey` 精确匹配；旧备份采样键失配回退旧算法（不限大小，只读首尾块），候选限全文哈希格式、跳过副本、可跨格式，唯一候选迁移、多候选记 `ambiguous`；`bookId` 权威并重映射数据。匹配书整体覆盖短批注、长笔记目录（frontmatter 与 `.book.json` 的 bookId/sourcePath 改写）、进度、标签/状态/评分、记忆与角色卡（含历史）、伴读设置；旧版角色来源与 `ask` 迁移，非法值保留当前值，未匹配保留；目标已绑定会话保留。

缺书跳过，独有书不变；主记录已删除的孤儿副本释放 `duplicateOf` 后仍按旧键匹配；全局提示词、reader 记忆、全局角色与伴读全局开关按备份覆盖；无 `presets.json` 保留预设。成功后 `configureLibrary` 绑定工作区。

## 接口与代码映射

见“代码”字段。

## 约束与失败行为

备份限绝对路径，恢复只写目标书库；zip 条目按段校验，空段、`..`、绝对路径、反斜杠与盘符被拒，并限大小/版本。未匹配留文件。恢复前导出快照且不自动清，失败回滚留路径。进度、预设、元信息、伴读设置、批注、长笔记、记忆与角色卡经各自写入队列。目标库已有无标记的用户 `notes/` 目录时不写标记、不恢复长笔记，避免书籍被排除。

## 验收与测试

- 跨路径匹配（`backup_restore_overwrites_matched_book_on_another_path`）、EPUB 指纹匹配（`backup_restore_matches_epub_full_content_key`）。
- 采样键回退（`backup_restore_matches_legacy_sampled_epub_content_key`、`backup_restore_matches_legacy_sampled_text_content_key`、`backup_restore_matches_legacy_sampled_large_file`、`backup_restore_matches_legacy_sampled_cross_format_text_target`）；多候选跳过（`backup_restore_skips_ambiguous_legacy_text_key_candidates`）；结果含歧义（`backup_panel_reports_ambiguous_restore_results`）。
- 缺书跳过留数据（`backup_restore_skips_books_missing_from_target_library`）、主记录已删除后匹配副本（`backup_restore_matches_copy_after_primary_file_deleted`）。
- 覆盖回滚、预设/记忆迁移、角色来源迁移、非法字段保留（`backup_restore_overwrites_target_data_and_snapshot_can_roll_back`、`backup_restore_migrates_presets_memory_and_companion`、`backup_restore_migrates_legacy_companion_settings`、`backup_restore_ignores_invalid_companion_fields_and_keeps_other_settings`）。
- 旧记忆角色文件不入（`backup_skips_legacy_memory_role_files`）、超限被拒（`backup_archive_rejects_oversized_uncompressed_entry`）；路径变化重置确认（`backup_panel_resets_confirmation_when_paths_change`）、Setup 路径同步（`setup_syncs_path_when_library_dir_changes_after_restore`）。
- 设置写排队（`backup_restore_serializes_settings_writes_behind_queue`）；进度、预设、批注与长笔记复用队列（`backup_restore_progress_write_shares_queue_with_saving_progress`、`backup_restore_presets_write_shares_prompt_queue`、`backup_restore_short_notes_write_shares_note_queue`、`backup_restore_long_notes_write_shares_book_queue`）。
- 路径按段校验（`backup_archive_allows_double_dot_inside_name_and_rejects_traversal`）；含 `..` 的长笔记目录可恢复（`backup_restore_accepts_long_note_dir_name_with_double_dot`）。
- 用户 `notes/` 目录不写标记且书籍留库（`backup_restore_keeps_user_notes_directory_scannable`）。
