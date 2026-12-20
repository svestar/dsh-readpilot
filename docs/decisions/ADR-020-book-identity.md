# ADR-020：书籍身份使用内容指纹与持久索引

- **状态：** accepted
- **日期：** 2026-11-10
- **范围：** FTR-045

## 背景

`bookId` 取路径，改名丢关联；哈希需迁移 0.3 数据。

## 决策

1. 保留路径 `bookId`，新增 `contentKey`：EPUB/TXT/MD 全文 SHA-256，PDF 大小+首尾采样。
2. `library-index.json` 持久化身份/元数据。
3. 路径优先；旧路径消失而内容键命中则复用旧 `bookId`。
4. 同路径内容变化保 `bookId`；仅精确键判副本不合并；旧样键仅迁移。调和两遍：解析 id 暂存关系，按精确键重建；未扫描侧保留，确认不同才清。消失/确定性排除（空文件、目录、排除目录）留 tombstone（`vanished`），释放关系并提升副本，不删记录；恢复按路径/键复用 id。根不可访问不探测不写索引，返回活动记录。扫描报告完整目录/截断/排除/不可读，仅完整未截断且确认消失才判；权限/忙/深度/截断/走查后消失保留；非权限读失败两轮退休并上报；探测在队列外可注入 stat。主改名关系不变。
5. 副本确认删除；删主仅提升无数据副本并沿用 id。
6. 索引损坏回退空，I/O 上抛，读失败跳过。
7. 旧样键只作迁移/旧备份回退，超限 `legacyKeysSkipped`，多候选 `ambiguous`；格式 1，只写全量。

## 备选方案

哈希需迁移；书名歧义；自动合并；重建丢关联。

## 后果

保留改名关联、0.3 id；代价读开销、清理、删除不可恢复、tombstone 体积。

验证：`content_key_ignores_path_and_changes_with_content`、`rename_reuses_book_id`、`duplicate_content_is_marked`、`rename_preserves_book_id_and_notes`、`duplicate_copy_can_be_deleted`、`delete_primary_promotes_copy_and_keeps_notes`、`duplicate_with_user_data_cannot_delete`、`epub_content_key_hashes_full_content`、`text_content_key_hashes_full_content`、`legacy_epub_index_record_keeps_book_id_after_rename`、`legacy_text_index_record_keeps_book_id_after_rename`、`legacy_sampled_collision_does_not_create_duplicates`、`legacy_path_migration_preserves_duplicate_without_primary_flip`、`legacy_rename_reuses_book_id_without_duplicate_from_legacy_match`、`legacy_primary_rename_with_copy_in_place_keeps_roles`、`replaced_primary_content_clears_dependent_duplicate`、`legacy_key_skipped_for_oversized_file`、`legacy_text_rename_to_markdown_keeps_book_id`、`unscanned_legacy_duplicate_keeps_relation_until_rescan`、`unscanned_side_keeps_duplicate_relation_both_directions`、`scanned_content_change_clears_duplicate_relation`、`large_markdown_middle_change_rebuilds_cache_and_search`、`backup_restore_matches_legacy_sampled_text_content_key`、`backup_restore_matches_legacy_sampled_cross_format_text_target`、`backup_restore_matches_legacy_sampled_large_file`、`backup_restore_skips_ambiguous_legacy_text_key_candidates`、`backup_panel_reports_ambiguous_restore_results`、`reconcile_vanished_primary_releases_duplicate_relation`、`missing_primary_releases_copy_duplicate_and_cleans_stale_record`、`accessible_unscanned_primary_keeps_duplicate_relation`、`backup_restore_matches_copy_after_primary_file_deleted`、`root_unavailable_preserves_index_and_duplicate_relations`、`eacces_and_ebusy_probe_errors_keep_records_and_relations`、`blocking_missing_probe_does_not_hold_index_write_queue`、`scan_rename_race_keeps_record_and_reuses_book_id`、`truncated_scan_keeps_unscanned_records_active`、`empty_file_primary_releases_duplicate_and_retires_record`、`directory_replaced_primary_releases_duplicate_and_retires_record`、`excluded_directory_primary_releases_duplicate_and_retires_record`、`restored_file_reuses_migrated_book_id_after_vanished_tombstone`、`vanished_record_tombstone_is_reused_by_content_key_at_new_path`、`repeated_non_permission_read_failure_retires_primary_after_second_round`；真实移动/UI 弹窗需手动回归。
