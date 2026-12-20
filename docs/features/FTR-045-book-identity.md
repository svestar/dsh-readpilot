# 书籍身份与迁移

- **ID：** FTR-045
- **名称：** 书籍身份与迁移
- **状态：** active
- **代码：** `src/host/modules/library/book.ts`（contentKeyFor、scanLibrary）；`src/host/modules/library/scan.ts`（createLibraryScan、reconcileLibraryDirectory）；`src/host/modules/library/probe.ts`（findMissingRecordIds）；`src/host/modules/library/index-store.ts`（reconcileBooks、findMissingRecordIds、deleteLibraryRecord）；`src/host/app.ts`（libraryBooks）；`src/host/api.ts`（deleteDuplicate）；`src/client/modules/library/LibraryView.ts`（DuplicateDialog、Library）；`src/client/modules/library/use-library-actions.ts`（deleteDuplicate）
- **测试：** `tests/library-index.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/library-duplicate-relation.test.ts`；`tests/library-scan-integrity.test.ts`

## 行为

EPUB/TXT/MD 全文 SHA-256，PDF 大小+首尾 64KiB；bookId 取路径，旧键迁移写回全量键。

library-index.json 存记录与 tombstone。reconcileBooks 两遍：先定 id 再按精确键重建副本，未扫描侧保留、确认不同才清。根不可访问不写索引，返回活动记录；扫描报完整目录/截断/排除/不可读；findMissingRecordIds 队列外可注入 stat，仅完整未截断且确认缺失/排除（空文件/目录）判消失，权限/忙/深度/截断/走查后消失留。消失/排除留 tombstone，释放关系并提升；恢复按路径/键复用 id；非权限读失败两轮退休；同路径留 id、替换清关系

旧键仅迁移，超限记 legacyKeysSkipped；同内容不合并，删副本删索引，删主提升无数据副本沿用 bookId；索引坏回退空，I/O 上抛，读失败跳过

## 接口与代码映射

book.ts（contentKeyFor、scanLibrary）；index-store.ts（reconcileBooks）。

## 约束与失败行为

删除限书库，越界 invalid-path；有数据副本 duplicate-has-data、非副本 not-duplicate；确认删除移除；失效扫描不提交；删除串行

## 验收与测试

- 身份：（`content_key_ignores_path_and_changes_with_content`）（`epub_content_key_hashes_full_content`）（`text_content_key_hashes_full_content`）（`legacy_epub_index_record_keeps_book_id_after_rename`）（`legacy_text_index_record_keeps_book_id_after_rename`）（`legacy_sampled_collision_does_not_create_duplicates`）（`legacy_path_migration_preserves_duplicate_without_primary_flip`）（`legacy_rename_reuses_book_id_without_duplicate_from_legacy_match`）（`legacy_primary_rename_with_copy_in_place_keeps_roles`）（`replaced_primary_content_clears_dependent_duplicate`）（`legacy_key_skipped_for_oversized_file`）（`legacy_text_rename_to_markdown_keeps_book_id`）（`unscanned_legacy_duplicate_keeps_relation_until_rescan`）（`unscanned_side_keeps_duplicate_relation_both_directions`）（`scanned_content_change_clears_duplicate_relation`）（`rename_reuses_book_id`）（`missing_primary_releases_copy_duplicate_and_cleans_stale_record`）（`accessible_unscanned_primary_keeps_duplicate_relation`）（`rename_preserves_book_id_and_notes`）（`large_markdown_middle_change_rebuilds_cache_and_search`）。
- 副本：（`duplicate_content_is_marked`）（`duplicate_copy_can_be_deleted`）（`delete_primary_promotes_copy_and_keeps_notes`）（`duplicate_with_user_data_cannot_delete`）（`concurrent_duplicate_deletes_keep_one_record`）。
- 索引：（`corrupt_index_rebuilds_empty`）（`library_index_read_io_error_propagates`）（`invalidate_discards_stale_scan_commit`）（`scan_reloads_latest_index_inside_queue`）（`delete_duplicate_merges_latest_index`）（`concurrent_delete_and_scan_keep_remaining_book_id`）。
- 完整性与竞态：（`root_unavailable_preserves_index_and_duplicate_relations`）。
