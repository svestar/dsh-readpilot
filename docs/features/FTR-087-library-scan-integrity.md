# 书库扫描完整性

- **ID：** FTR-087
- **名称：** 书库扫描完整性
- **状态：** active
- **代码：** `src/host/modules/library/book.ts`（`scanLibraryWithLegacyKeys`、`ScanCoverage`）；`src/host/modules/library/scan.ts`（`createLibraryScan`、`reconcileLibraryDirectory`、`booksFromIndex`）；`src/host/modules/library/probe.ts`（`findMissingRecordIds`、`confirmedAbsent`、`isWithin`）；`src/host/modules/library/index-store.ts`（`reconcileBooks`、`ReconcileOptions`、`LibraryRecord`）；`src/host/modules/library/record-roles.ts`（`findRevivalPrimary`、`assignPromotedSuccessors`、`libraryPathKey`）；`src/host/modules/library/duplicate.ts`（`createDuplicateService`）
- **测试：** `tests/library-scan-integrity.test.ts`；`tests/library-duplicate-relation.test.ts`；`tests/library-record-identity.test.ts`

## 行为

扫描返回根可访问、截断、完整目录、排除项与不可读路径；根不可访问不写索引，只回退当前根在校记录，切根不暴露旧根。probe 队列外只 stat，仅根可访问且未截断时判定：排除、确认缺失（含父路径已非目录）或空文件/目录转 tombstone；权限、忙、IO、深度限制与走查后消失保留，非权限读失败两轮退休。探测按代次核对，晚到结果不覆盖已提交状态；tombstone 复活不抢占存活主记录；id 冲突确定性派生。tombstone 保留原主副身份与消失后接替主身份的副本（`wasDuplicateOf`），复活记录继承为副本，不按新 mtime 翻转 canonical；缺该字段时按未扫描的活跃同内容主记录兜底；路径按小写归一化，仅大小写改名沿用原 bookId；改名候选限当前根，跨根同内容各自分配 id，继任主与 tombstone 只在本根配对。删主记录按数据归属选保留侧：主无数据副本有数据则删主文件与记录并释放关系，两侧都有数据拒绝。同内容组以同一写队列内的索引活跃记录为准并限当前根，stat 剔除文件缺失者，有效副本不足两份拒绝，不删最后一个物理副本。派生索引按当前根活跃记录清理，扫描被上限/深度/瞬时不可读截断时不清理未扫到的书。

## 接口与代码映射

见代码字段。

## 约束与失败行为

同一 bookId 不得被两条记录占用。删重复仅在保留侧无数据或仅一侧有数据时成功，两侧都有抛 `duplicate-has-data`；文件缺失的记录不作删除目标也不计入副本，组内不足两份抛 `not-duplicate`；按书数据含笔记、进度、会话、元数据、记忆卡、角色卡、草稿与本书伴读设置，读失败按有数据处理。

## 验收与测试

- 扫描（`eacces_and_ebusy_probe_errors_keep_records_and_relations`）（`blocking_missing_probe_does_not_hold_index_write_queue`）（`truncated_scan_keeps_unscanned_records_active`）（`empty_file_primary_releases_duplicate_and_retires_record`）（`directory_replaced_primary_releases_duplicate_and_retires_record`）（`excluded_directory_primary_releases_duplicate_and_retires_record`）（`parent_replaced_by_file_marks_vanished`）（`repeated_non_permission_read_failure_retires_primary_after_second_round`）。
- 身份（`scan_rename_race_keeps_record_and_reuses_book_id`）（`restored_file_reuses_migrated_book_id_after_vanished_tombstone`）（`vanished_record_tombstone_is_reused_by_content_key_at_new_path`）（`stale_probe_keeps_fresh_commit`）（`root_unavailable_only_current_root`）（`revived_tombstone_keeps_live_copy`）（`fallback_id_avoids_migrated_tombstone`）（`fallback_id_unique_after_recreate`）。
- 根隔离（`revived_copy_keeps_original_primary_role`）（`revived_copy_tombstone_keeps_duplicate_role`）（`revived_primary_tombstone_keeps_promoted_copy_as_primary`）（`vanished_primary_hands_role_to_promoted_copy`）（`windows_case_only_rename_keeps_book_id`）（`cross_root_content_does_not_reuse_book_id`）（`cross_root_tombstone_does_not_attach_to_other_root`）。
- 删除（`delete_primary_keeps_data_bearing_revived_copy`）（`duplicate_delete_refuses_when_sibling_file_is_gone`）（`duplicate_with_per_book_data_cannot_delete`）（`rescan_keeps_semantic_index_of_unscanned_active_book`）。
