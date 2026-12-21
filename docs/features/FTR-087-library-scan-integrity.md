# 书库扫描完整性

- **ID：** FTR-087
- **名称：** 书库扫描完整性
- **状态：** active
- **代码：** `src/host/modules/library/book.ts`（`scanLibraryWithLegacyKeys`、`ScanCoverage`）；`src/host/modules/library/scan.ts`（`createLibraryScan`、`reconcileLibraryDirectory`、`booksFromIndex`）；`src/host/modules/library/probe.ts`（`findMissingRecordIds`、`confirmedAbsent`、`isWithin`）；`src/host/modules/library/index-store.ts`（`reconcileBooks`、`ReconcileOptions`、`LibraryRecord`）；`src/host/modules/library/record-roles.ts`（`findRevivalPrimary`、`assignPromotedSuccessors`、`libraryPathKey`）；`src/host/modules/library/duplicate.ts`（`createDuplicateService`）
- **测试：** `tests/library-scan-integrity.test.ts`；`tests/library-duplicate-relation.test.ts`；`tests/library-record-identity.test.ts`；`tests/library-data-guard.test.ts`

## 行为

扫描返回可访问性、截断、不可读路径；根不可访问不写索引，只回退本根记录。probe 队列外只 stat，可访问且未截断才判定：排除、缺失（父路径非目录）或空文件/目录转 tombstone；权限、忙、IO、深度限制与走查后消失保留，非权限读失败两轮退休。探测按代次核对，晚到不覆盖已提交状态；复活不抢占存活主记录；id 冲突确定性派生。删主按数据归属选保留侧，两侧都有或数据不可核对时拒绝。同内容组取同队列活跃记录并限本根，stat 剔除缺失文件，不足两份拒绝，不删最后一个物理副本；删前复核两侧：符号链接、同一物理文件或任一侧 contentKey 不符即中止；笔记目录或条目不可读、会话与伴读文件损坏按有数据。带标记的 `notes/` 仅顶层无书籍文件时整目录排除，否则按普通目录扫描并跳过插件子目录。派生索引按本根活跃记录清理，截断时不清理未扫书。

## 接口与代码映射

见代码字段。

## 约束与失败行为

bookId 不重复占用。删重复仅在一侧无数据时成功，两侧都有抛 `duplicate-has-data`；文件缺失者不作目标也不计副本，不足两份抛 `not-duplicate`；按书数据含笔记、进度、会话、元数据、记忆卡/角色卡/其撤销历史、草稿与伴读，读失败按有数据；删前复核失败抛 `not-duplicate`。

## 验收与测试

- 扫描（`eacces_and_ebusy_probe_errors_keep_records_and_relations`）（`blocking_missing_probe_does_not_hold_index_write_queue`）（`truncated_scan_keeps_unscanned_records_active`）（`empty_file_primary_releases_duplicate_and_retires_record`）（`excluded_directory_primary_releases_duplicate_and_retires_record`）（`repeated_non_permission_read_failure_retires_primary_after_second_round`）（`marked_notes_dir_with_user_books_is_scanned`）。
- 身份（`scan_rename_race_keeps_record_and_reuses_book_id`）（`restored_file_reuses_migrated_book_id_after_vanished_tombstone`）（`vanished_record_tombstone_is_reused_by_content_key_at_new_path`）（`stale_probe_keeps_fresh_commit`）（`root_unavailable_only_current_root`）（`revived_tombstone_keeps_live_copy`）（`fallback_id_avoids_migrated_tombstone`）。
- 根隔离（`revived_copy_keeps_original_primary_role`）（`revived_primary_tombstone_keeps_promoted_copy_as_primary`）（`vanished_primary_hands_role_to_promoted_copy`）（`windows_case_only_rename_keeps_book_id`）（`cross_root_content_does_not_reuse_book_id`）（`cross_root_tombstone_does_not_attach_to_other_root`）。
- 删除（`delete_primary_keeps_data_bearing_revived_copy`）（`duplicate_delete_refuses_when_sibling_file_is_gone`）（`duplicate_with_per_book_data_cannot_delete`）（`card_history_blocks_delete`）（`rewritten_copy_blocks_delete`）（`rewritten_deleted_side_blocks_delete`）（`duplicate_delete_refused_when_note_meta_corrupt`）（`duplicate_delete_refused_when_note_file_unreadable`）（`corrupt_sessions_blocks_duplicate_delete`）（`corrupt_companion_settings_blocks_duplicate_delete`）（`symlink_copy_blocks_delete`）（`rescan_keeps_semantic_index_of_unscanned_active_book`）。
