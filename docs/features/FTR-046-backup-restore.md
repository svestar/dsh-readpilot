# 备份与覆盖恢复

- **ID：** FTR-046
- **名称：** 备份与覆盖恢复
- **状态：** active
- **代码：** `src/host/modules/backup/index.ts`（`exportBackup`、`restoreBackup`）；`src/host/api.ts`（`backupExport`、`backupRestore`）；`src/client/modules/library/panels.ts`（`BackupPanel`、`Setup`）；`src/client/modules/library/use-library-actions.ts`（`backupExport`、`backupRestore`）
- **测试：** `tests/backup.test.ts`；`tests/backup-settings.test.ts`

## 行为

“导出备份”写 zip 到 `$DSH_HOME/dsh-readpilot/backups/`；manifest 记版本/时间/每书 `bookId`/`contentKey`/书名/格式；数据含批注、长笔记、提示词、记忆、角色卡、进度、标签/状态/评分、伴读设置；原书、`settings.json`、workspaceId、会话、缓存、回执与旧 `memory/role.md`、`.history/role/` 不入。

“覆盖恢复”选备份与目标书库：按 `contentKey` 精确匹配；旧备份 EPUB/TXT/MD 采样键失配回退旧算法（不限大小，只读首尾块），仅唯一候选迁移，多候选跳过记 `ambiguous`；`bookId` 权威并重映射数据。匹配书整体覆盖：

- 短批注 JSON 替换；
- 长笔记目录替换，frontmatter 与 `.book.json` bookId/sourcePath 改写；
- 阅读进度、标签、状态、评分替换；
- 记忆卡、角色卡与各自历史替换；
- 伴读设置笔记上下文、记忆开关、自动应用、角色框架提示替换；旧版角色来源与 `ask` 迁移，非法值不破坏当前值，未匹配保留；
- 目标已绑定伴读会话保留，不导入/覆盖旧机器会话。

目标缺书跳过，独有书不变；全局提示词、记忆 reader 卡、全局角色与伴读全局开关按备份覆盖；无 `presets.json` 保留预设。

恢复前导出快照（`pre-restore-*.zip`），失败回滚报错；成功后 `configureLibrary` 绑定新工作区，不恢复 workspaceId。

设置页“备份与恢复”含导出、zip/目标路径与两步确认；不逐本合并。结果含匹配/跳过/批注/长笔记/歧义/快照；路径变更（导出/选目录/输入/默认）重置确认；Setup 路径随书库同步，恢复后不留过时路径。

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

备份限绝对路径，恢复只写目标书库；校验 zip 条目/路径/版本。不复制原书；未匹配跳过留文件；匹配覆盖旧数据，未匹配不变。快照不自动清；失败尽力回滚并留快照路径。伴读设置与元信息同队列写，保留并发修改。

## 验收与测试

- 跨路径 contentKey 匹配（`backup_restore_overwrites_matched_book_on_another_path`）。
- EPUB 全量指纹匹配（`backup_restore_matches_epub_full_content_key`）。
- 旧备份采样键回退（`backup_restore_matches_legacy_sampled_epub_content_key`、`backup_restore_matches_legacy_sampled_text_content_key`、`backup_restore_matches_legacy_sampled_large_file`）；文本多候选跳过（`backup_restore_skips_ambiguous_legacy_text_key_candidates`）；结果含歧义与书 ID（`backup_panel_reports_ambiguous_restore_results`）。
- 目标缺书跳过留数据（`backup_restore_skips_books_missing_from_target_library`）。
- 旧数据覆盖，快照回滚批注/笔记/进度（`backup_restore_overwrites_target_data_and_snapshot_can_roll_back`）。
- 预设/记忆卡/伴读按目标 id 迁移（`backup_restore_migrates_presets_memory_and_companion`）。
- 旧版角色来源与 `ask` 迁移（`backup_restore_migrates_legacy_companion_settings`）。
- 非法字段不破坏，未匹配留（`backup_restore_ignores_invalid_companion_fields_and_keeps_other_settings`）。
- 旧记忆角色文件不入（`backup_skips_legacy_memory_role_files`）。
- 单条/总量超限被拒（`backup_archive_rejects_oversized_uncompressed_entry`）。
- 路径/导出变化重置确认（`backup_panel_resets_confirmation_when_paths_change`）。
- 目录变化同步 Setup 路径（`setup_syncs_path_when_library_dir_changes_after_restore`）。
- 设置写排队不被旧写覆盖（`backup_restore_serializes_settings_writes_behind_queue`）。
