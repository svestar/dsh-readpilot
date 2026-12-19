# ADR-020：书籍身份使用内容指纹与持久索引

- **状态：** accepted
- **日期：** 2026-11-10
- **范围：** FTR-045

## 背景

`bookId` 取路径 SHA-1，路径一变批注/进度/会话/长笔记/记忆就和新书对不上；改用内容哈希需迁移 0.3 数据。

## 决策

1. 保留路径 `bookId`，新增 `contentKey`：EPUB/TXT/MD 全文 SHA-256，PDF 大小+首尾 64 KiB SHA-256（小文件读全文）。
2. 在 `$DSH_HOME/dsh-readpilot/library-index.json` 持久化 `bookId`、`contentKey`、路径与文件元数据。
3. 扫描优先按路径匹配；旧路径不存在但 `contentKey` 命中时复用旧 `bookId` 并更新路径。
4. 同一路径内容变化保留 `bookId` 只更新 `contentKey`；内容相同、路径不同标 `duplicateOf`，不自动合并。只有精确 `contentKey` 决定内容相等与副本关系；旧采样键只用于改名/移动迁移，不参与主副本判定。调和两遍：先解析全部 `bookId`、迁移路径/指纹并暂存原 `duplicateOf`；再按精确 `contentKey` 重建主副本，未扫描侧旧关系（双向）保留，仅双方本轮确认不同才清。扫描层 `findMissingRecordIds` 核对未扫描旧记录：仅路径不存在（ENOENT/ENOTDIR）视为消失，释放副本关系并清理旧记录；仍存在/不可访问（权限等）保留。主改名副本留原位关系不变。
5. 副本用户删除并确认；删副本移除文件与索引，删主时剩余副本无批注/进度/会话/标签/评分/长笔记则提升为主沿用原 `bookId`，有数据拒绝。
6. 索引缺失、损坏或版本不符时从空索引重建（其他 I/O 错误上抛）；读取内容失败的文件跳过，不阻塞其余书库。
7. 全量 SHA-256 后保留旧首尾采样键兼容：扫描仅在传入旧索引、候选无同路径/精确记录且有待迁移旧记录时按需计算（按大小匹配、可跨格式，超 `MAX_LEGACY_KEY_BYTES` 跳过记 `legacyKeysSkipped`），改名/移动且精确键无匹配时用旧键命中旧记录复用 `bookId` 并写回新键，不用旧键建立/继承副本关系；旧备份失配后按旧键匹配目标 EPUB/TXT/MD（可跨格式、跳过副本，不限大小只读首尾固定块），仅唯一候选迁移，多候选跳过并报 `ambiguous`。索引/备份格式保持 1；新记录/新备份只写全量键。

## 备选方案

- 内容哈希作 `bookId`：需迁移全部 0.3 数据。
- 书名/作者作身份：同名书、合集、多版本有歧义。
- 自动合并同内容副本：会把两份悄悄合一。
- 不建索引每次重建：移动丢关联。

## 后果

收益：改名/移动后保留批注、进度与长笔记关联；同内容副本可见不丢文件；0.3 `bookId` 不变。

代价：EPUB/TXT/MD 每次全文读取，PDF 采样有碰撞；索引需持久化清理；删除不可恢复；删主仅提升无数据副本且不迁移数据；同路径替换沿用旧 `bookId` 或误认同书。

验证：身份/副本（`content_key_ignores_path_and_changes_with_content`、`rename_reuses_book_id`、`duplicate_content_is_marked`、`rename_preserves_book_id_and_notes`、`duplicate_copy_can_be_deleted`、`delete_primary_promotes_copy_and_keeps_notes`、`duplicate_with_user_data_cannot_delete`）；旧键与迁移（`epub_content_key_hashes_full_content`、`text_content_key_hashes_full_content`、`legacy_epub_index_record_keeps_book_id_after_rename`、`legacy_text_index_record_keeps_book_id_after_rename`、`legacy_sampled_collision_does_not_create_duplicates`、`legacy_path_migration_preserves_duplicate_without_primary_flip`、`legacy_rename_reuses_book_id_without_duplicate_from_legacy_match`、`legacy_primary_rename_with_copy_in_place_keeps_roles`、`replaced_primary_content_clears_dependent_duplicate`、`legacy_key_skipped_for_oversized_file`、`legacy_text_rename_to_markdown_keeps_book_id`、`unscanned_legacy_duplicate_keeps_relation_until_rescan`、`unscanned_side_keeps_duplicate_relation_both_directions`、`scanned_content_change_clears_duplicate_relation`、`large_markdown_middle_change_rebuilds_cache_and_search`、`backup_restore_matches_legacy_sampled_text_content_key`、`backup_restore_matches_legacy_sampled_cross_format_text_target`、`backup_restore_matches_legacy_sampled_large_file`、`backup_restore_skips_ambiguous_legacy_text_key_candidates`、`backup_panel_reports_ambiguous_restore_results`、`reconcile_vanished_primary_releases_duplicate_relation`、`missing_primary_releases_copy_duplicate_and_cleans_stale_record`、`accessible_unscanned_primary_keeps_duplicate_relation`、`backup_restore_matches_copy_after_primary_file_deleted`）；真实移动/UI 弹窗需手动回归。
