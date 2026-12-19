# 书籍身份与迁移

- **ID：** FTR-045
- **名称：** 书籍身份与迁移
- **状态：** active
- **代码：** `src/host/modules/library/book.ts`（contentKeyFor、scanLibrary）；`src/host/modules/library/index-store.ts`（reconcileBooks、findMissingRecordIds、deleteLibraryRecord）；`src/host/app.ts`（libraryBooks）；`src/host/api.ts`（deleteDuplicate）；`src/client/modules/library/LibraryView.ts`（DuplicateDialog、Library）；`src/client/modules/library/use-library-actions.ts`（deleteDuplicate）
- **测试：** `tests/library-index.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/library-duplicate-relation.test.ts`

## 行为

EPUB/TXT/MD 全文 SHA-256，PDF 大小+首尾 64KiB 哈希为 contentKey；bookId 取路径；旧键迁移写回全量键。

library-index.json 存身份/元数据。reconcileBooks 两遍：先按同路径/精确键/旧采样键解析 bookId 暂存 duplicateOf；再按精确键重建主副本，未扫描侧保留，双方确认不同才清。扫描层 findMissingRecordIds 核对未扫描旧记录：仅 ENOENT/ENOTDIR 判消失，释放关系并清理旧记录；仍存在或不可访问（权限等）保留。同路径留 bookId，替换清关系。

旧键仅全量哈希且无同路径/精确记录时按大小跨格式计算；超限跳过记 legacyKeysSkipped。

同内容不合并：先扫描为主，余标 duplicateOf；删副本并删索引（确认）；删主提升无数据副本沿用 bookId/数据，否则拒绝。

索引缺失/损坏/版本不符回退空；I/O 错误上抛；读取失败跳过。

## 接口与代码映射

`src/host/modules/library/book.ts`：contentKeyFor、scanLibrary；`src/host/modules/library/index-store.ts`：reconcileBooks、findMissingRecordIds；`src/host/api.ts`：deleteDuplicate；`src/client/modules/library/LibraryView.ts`：DuplicateDialog、Library。

## 约束与失败行为

不读元数据；旧键仅迁移/旧备份。删除限书库，越界 invalid-path；有数据副本 duplicate-has-data、非副本 not-duplicate；索引保留复用 bookId；失效扫描不提交；删除串行。

## 验收与测试

- 身份：（`content_key_ignores_path_and_changes_with_content`）（`epub_content_key_hashes_full_content`）（`text_content_key_hashes_full_content`）（`legacy_epub_index_record_keeps_book_id_after_rename`）（`legacy_text_index_record_keeps_book_id_after_rename`）（`legacy_sampled_collision_does_not_create_duplicates`）（`legacy_path_migration_preserves_duplicate_without_primary_flip`）（`legacy_rename_reuses_book_id_without_duplicate_from_legacy_match`）（`legacy_primary_rename_with_copy_in_place_keeps_roles`）（`replaced_primary_content_clears_dependent_duplicate`）（`legacy_key_skipped_for_oversized_file`）（`legacy_text_rename_to_markdown_keeps_book_id`）（`unscanned_legacy_duplicate_keeps_relation_until_rescan`）（`unscanned_side_keeps_duplicate_relation_both_directions`）（`scanned_content_change_clears_duplicate_relation`）（`rename_reuses_book_id`）（`missing_primary_releases_copy_duplicate_and_cleans_stale_record`）（`accessible_unscanned_primary_keeps_duplicate_relation`）（`rename_preserves_book_id_and_notes`）（`large_markdown_middle_change_rebuilds_cache_and_search`）。
- 副本：（`duplicate_content_is_marked`）（`duplicate_copy_can_be_deleted`）（`delete_primary_promotes_copy_and_keeps_notes`）（`duplicate_with_user_data_cannot_delete`）（`concurrent_duplicate_deletes_keep_one_record`）。
- 索引：（`corrupt_index_rebuilds_empty`）（`library_index_read_io_error_propagates`）（`invalidate_discards_stale_scan_commit`）（`scan_reloads_latest_index_inside_queue`）（`delete_duplicate_merges_latest_index`）（`concurrent_delete_and_scan_keep_remaining_book_id`）。
