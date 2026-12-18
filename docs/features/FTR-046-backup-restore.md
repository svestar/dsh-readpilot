# 备份与覆盖恢复

- **ID：** FTR-046
- **名称：** 备份与覆盖恢复
- **状态：** active
- **代码：** `src/host/modules/backup/index.ts`（`exportBackup`、`restoreBackup`）；`src/host/api.ts`（`backupExport`、`backupRestore`）；`src/client/modules/library/panels.ts`（`BackupPanel`、`Setup`）；`src/client/modules/library/use-library-actions.ts`（`backupExport`、`backupRestore`）
- **测试：** `tests/backup.test.ts`；`tests/backup-settings.test.ts`

## 行为

“导出备份”生成 zip 写入 `$DSH_HOME/dsh-readpilot/backups/`。manifest 记版本、时间与每本书 `bookId`、`contentKey`、书名、格式；数据含短批注、长笔记、提示词、记忆、角色卡、进度、标签/状态/评分与伴读设置。原书、`settings.json`、workspaceId、会话、缓存、回执与旧 `memory/role.md`、`.history/role/` 不入。

“覆盖恢复”选备份 zip 与目标书库目录：按 `contentKey` 精确匹配；旧备份 EPUB/TXT/MD 采样键失配回退旧算法，仅唯一候选迁移，多候选跳过并在可选 `ambiguous` 报告；目标 `bookId` 权威并重映射数据。匹配书整体覆盖：

- 短批注 JSON 替换；
- 长笔记目录替换，frontmatter 与 `.book.json` bookId/sourcePath 改写；
- 阅读进度、标签、状态、评分替换；
- 记忆卡、角色卡与各自历史替换；
- 伴读设置的笔记上下文、记忆开关、自动应用与角色框架提示替换；旧版角色来源与 `ask` 迁移，非法值不破坏当前值，未匹配保留；
- 目标当前已绑定的伴读会话保留，不导入或覆盖旧机器会话。

目标缺书跳过，目标独有书不变。全局提示词、记忆 reader 卡、全局角色与伴读全局开关按备份覆盖；无 `presets.json` 保留预设。

恢复前导出快照（`pre-restore-*.zip`），失败回滚并报错；成功后 `configureLibrary` 绑定新工作区，不恢复旧 workspaceId。

设置页“备份与恢复”含导出、zip 路径、目标书库路径和两步确认；不逐本合并。路径变更（导出新 zip、选目录、输入、默认路径）重置确认；Setup 路径与当前书库同步，恢复后不保留过时路径。

## 接口与代码映射

| 入口/符号 | 位置 |
|---|---|
| `exportBackup` | `src/host/modules/backup/index.ts:exportBackup` |
| `restoreBackup` | `src/host/modules/backup/index.ts:restoreBackup` |
| `backupExport` | `src/host/api.ts:backupExport` |
| `backupRestore` | `src/host/api.ts:backupRestore` |
| `BackupPanel` | `src/client/modules/library/panels.ts:BackupPanel` |
| `backupExport` / `backupRestore` | `src/client/modules/library/use-library-actions.ts:backupExport` |

## 约束与失败行为

备份限绝对路径，恢复只写目标书库；校验 zip 条目数/路径/版本。恢复不复制原书；未匹配数据跳过且原文件保留；匹配书旧数据覆盖，未匹配书不变。快照不自动清理；失败尽力回滚，回滚失败保留快照路径。会话不入备份，目标已绑定会话保留。伴读设置与元信息写入同队列，保留并发修改。

## 验收与测试

- 跨路径按 contentKey 匹配并改写数据（`backup_restore_overwrites_matched_book_on_another_path`）。
- EPUB 全量指纹备份按精确匹配恢复（`backup_restore_matches_epub_full_content_key`）。
- 旧备份的 EPUB/文本采样键回退匹配并迁移（`backup_restore_matches_legacy_sampled_epub_content_key`、`backup_restore_matches_legacy_sampled_text_content_key`）；文本旧键多候选跳过并报告（`backup_restore_skips_ambiguous_legacy_text_key_candidates`）。
- 目标缺书跳过保留数据（`backup_restore_skips_books_missing_from_target_library`）。
- 旧数据被覆盖，快照可回滚批注、长笔记与进度（`backup_restore_overwrites_target_data_and_snapshot_can_roll_back`）。
- 预设、记忆卡与伴读设置按目标 id 迁移（`backup_restore_migrates_presets_memory_and_companion`）。
- 旧版角色来源与 `ask` 迁移（`backup_restore_migrates_legacy_companion_settings`）。
- 非法字段不破坏设置，未匹配保留（`backup_restore_ignores_invalid_companion_fields_and_keeps_other_settings`）。
- 旧记忆角色文件不入备份/恢复（`backup_skips_legacy_memory_role_files`）。
- 单条或总量超限被拒绝（`backup_archive_rejects_oversized_uncompressed_entry`）。
- 路径/导出变化重置确认（`backup_panel_resets_confirmation_when_paths_change`）。
- 目录变化同步 Setup 路径（`setup_syncs_path_when_library_dir_changes_after_restore`）。
- 恢复设置写入排在队列后不被旧写覆盖（`backup_restore_serializes_settings_writes_behind_queue`）。
