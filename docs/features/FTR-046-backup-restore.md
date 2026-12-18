# 备份与覆盖恢复

- **ID：** FTR-046
- **名称：** 备份与覆盖恢复
- **状态：** active
- **代码：** `src/host/modules/backup/index.ts`（`exportBackup`、`restoreBackup`）；`src/host/api.ts`（`backupExport`、`backupRestore`）；`src/client/modules/library/panels.ts`（`BackupPanel`、`Setup`）；`src/client/modules/library/use-library-actions.ts`（`backupExport`、`backupRestore`）
- **测试：** `tests/backup.test.ts`；`tests/backup-settings.test.ts`

## 行为

“导出备份”生成 zip 写入 `$DSH_HOME/dsh-readpilot/backups/`。manifest 记版本、创建时间与每本书的 `bookId`、`contentKey`、书名和格式；数据含短批注、长笔记、提示词预设、记忆、角色卡、进度、标签/状态/评分与伴读设置。原书、`settings.json`、workspaceId、会话、缓存与动作回执不入备份；旧 `memory/role.md`、`.history/role/` 也不入。

“覆盖恢复”选择备份 zip 与目标书库目录。恢复扫描目标书库，按 `contentKey` 匹配备份书籍；目标 `bookId` 为权威 ID，重映射备份数据。匹配书整体覆盖：

- 短批注 JSON 替换；
- 长笔记目录替换，frontmatter 与 `.book.json` 的 bookId/sourcePath 改写；
- 阅读进度、标签、状态、评分替换；
- 记忆卡、角色卡与各自历史替换；
- 伴读设置中的笔记上下文、记忆开关、自动应用与全局/按书角色框架提示替换；旧版布尔角色来源与 `ask` 记忆模式按加载规则迁移，非法值不破坏当前值，未匹配项保留；
- 目标书库当前已绑定的伴读会话保留，不导入或覆盖旧机器的会话。

备份有而目标找不到的书跳过；目标不在备份里的书保持现状。全局提示词、记忆 reader 卡、全局角色与伴读全局开关按备份覆盖；备份无 `presets.json` 时保留目标预设。

恢复前导出目标快照（`pre-restore-*.zip`）；失败时尝试用快照回滚并在错误返回路径。成功后用 `configureLibrary` 把目标书库绑定到新工作区，不恢复旧 workspaceId。

设置页的“备份与恢复”提供导出、zip 路径、目标书库路径和两步确认；不做逐本合并或冲突选择。任何路径变更（导出写入新 zip、选目录、输入或默认路径更新）都重置确认状态，需重新确认。Setup 路径状态与当前书库目录同步，恢复成功后不保留过时目标路径。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `exportBackup` | `src/host/modules/backup/index.ts:exportBackup` | 生成 manifest 与 zip，收集笔记/记忆/全局 |
| `restoreBackup` | `src/host/modules/backup/index.ts:restoreBackup` | 快照、匹配 contentKey、覆盖/回滚 |
| `backupExport` | `src/host/api.ts:backupExport` | 导出当前书库 |
| `backupRestore` | `src/host/api.ts:backupRestore` | 校验路径、恢复并重绑工作区 |
| `BackupPanel` | `src/client/modules/library/panels.ts:BackupPanel` | 导出/恢复与两步确认 |
| `backupExport` / `backupRestore` | `src/client/modules/library/use-library-actions.ts:backupExport` | 调 RPC 并刷新 |

## 约束与失败行为

备份仅接受绝对路径，恢复只写目标书库；zip 条目数、路径与 manifest 版本校验。恢复不复制原书；未匹配的备份书籍数据跳过且备份原文件保留。目标匹配书籍旧数据被覆盖，未匹配书籍不变。快照不自动清理；失败回滚尽力而为，回滚也失败时错误保留快照路径。会话不入备份；目标已绑定会话保留，未绑定需新建。伴读设置与书库元信息写入走同一队列，保留并发修改。

## 验收与测试

- 跨路径按 contentKey 匹配并改写目标 bookId 数据（`backup_restore_overwrites_matched_book_on_another_path`）。
- 目标缺书时跳过并保留目标数据（`backup_restore_skips_books_missing_from_target_library`）。
- 目标旧数据被覆盖，恢复前快照可回滚批注、长笔记与进度（`backup_restore_overwrites_target_data_and_snapshot_can_roll_back`）。
- 预设、记忆卡与伴读设置按目标 bookId 迁移（`backup_restore_migrates_presets_memory_and_companion`）。
- 旧版布尔角色来源与 `ask` 记忆模式按加载规则迁移（`backup_restore_migrates_legacy_companion_settings`）。
- 非法字段不破坏当前设置，未匹配书设置保留（`backup_restore_ignores_invalid_companion_fields_and_keeps_other_settings`）。
- 旧记忆角色文件不入备份，也不在恢复时写入（`backup_skips_legacy_memory_role_files`）。
- 解压后单条或总量超限的备份被拒绝（`backup_archive_rejects_oversized_uncompressed_entry`）。
- 恢复确认状态在导出、选目录、输入或默认路径变化后重置（`backup_panel_resets_confirmation_when_paths_change`）。
- 恢复后书库目录变化同步到 Setup 路径输入（`setup_syncs_path_when_library_dir_changes_after_restore`）。
- 恢复设置写入排在既有队列之后，不被并发旧写入覆盖（`backup_restore_serializes_settings_writes_behind_queue`）。
