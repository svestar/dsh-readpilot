# 书库扫描完整性

- **ID：** FTR-087
- **名称：** 书库扫描完整性
- **状态：** active
- **代码：** `src/host/modules/library/book.ts`（`scanLibraryWithLegacyKeys`、`ScanCoverage`）；`src/host/modules/library/scan.ts`（`createLibraryScan`、`reconcileLibraryDirectory`、`booksFromIndex`）；`src/host/modules/library/probe.ts`（`findMissingRecordIds`、`confirmedAbsent`、`isWithin`）；`src/host/modules/library/index-store.ts`（`reconcileBooks`、`ReconcileOptions`、`LibraryRecord`）；`src/host/modules/library/record-roles.ts`（`findRevivalPrimary`、`assignPromotedSuccessors`、`libraryPathKey`）；`src/host/modules/library/duplicate.ts`（`createDuplicateService`）
- **测试：** `tests/library-scan-integrity.test.ts`；`tests/library-duplicate-relation.test.ts`；`tests/library-record-identity.test.ts`

## 行为

扫描返回根可访问、截断、完整访问目录、确定性排除目录与路径、不可读路径；根不可访问不写索引，只回退当前根的在校记录，根切换不暴露旧根。probe 在队列外只做 stat，仅根可访问且未截断时判定：确定性排除、确认缺失（含父路径已非目录）或空文件/目录转 tombstone；权限、忙、IO、深度限制与走查后消失保留，非权限读失败连续两轮退休。探测结果按记录代次核对，晚到结果不覆盖已提交状态；tombstone 复活不抢占存活主记录；回退分配的 bookId 冲突时确定性派生新 id。tombstone 记录保留原主副身份与消失后接替主身份的副本（`wasDuplicateOf`），复活记录继承为继任主的副本，不按新 mtime 翻转 canonical；旧索引缺该字段时按未扫描的活跃同内容主记录兜底；Windows 路径按小写归一化比较，仅大小写改名沿用原 bookId；改名候选限当前书库根，跨根同内容文件各自分配 id，继任主记录与 tombstone 只在本根内配对。删除主记录时按用户数据归属选择保留侧：主无数据而副本有数据则删主文件与主记录并释放副本关系，两侧都有用户数据时拒绝删除。

## 接口与代码映射

见代码字段。

## 约束与失败行为

根不可访问不提交索引；截断、权限、忙与走查竞态一律不判消失；探测错误经 `onError` 上报不静默；父路径已非目录按缺失处理；同一 bookId 不得被两条记录占用；复活记录不得成为 canonical，跨根不得复用 bookId，跨根同内容书不得互相挂靠。删除重复仅在保留侧无数据或仅一侧有数据时成功，两侧都有用户数据抛 `duplicate-has-data`。

## 验收与测试

- 完整性与探测（`eacces_and_ebusy_probe_errors_keep_records_and_relations`）（`blocking_missing_probe_does_not_hold_index_write_queue`）（`truncated_scan_keeps_unscanned_records_active`）（`empty_file_primary_releases_duplicate_and_retires_record`）（`directory_replaced_primary_releases_duplicate_and_retires_record`）（`excluded_directory_primary_releases_duplicate_and_retires_record`）（`parent_replaced_by_file_marks_vanished`）（`repeated_non_permission_read_failure_retires_primary_after_second_round`）。
- 竞态与身份（`scan_rename_race_keeps_record_and_reuses_book_id`）（`restored_file_reuses_migrated_book_id_after_vanished_tombstone`）（`vanished_record_tombstone_is_reused_by_content_key_at_new_path`）（`stale_probe_keeps_fresh_commit`）（`root_unavailable_only_current_root`）（`revived_tombstone_keeps_live_copy`）（`fallback_id_avoids_migrated_tombstone`）（`fallback_id_unique_after_recreate`）。
- 角色继承与根隔离（`revived_copy_keeps_original_primary_role`）（`revived_copy_tombstone_keeps_duplicate_role`）（`revived_primary_tombstone_keeps_promoted_copy_as_primary`）（`vanished_primary_hands_role_to_promoted_copy`）（`windows_case_only_rename_keeps_book_id`）（`cross_root_content_does_not_reuse_book_id`）（`cross_root_tombstone_does_not_attach_to_other_root`）。
- 重复删除的数据归属（`delete_primary_keeps_data_bearing_revived_copy`）。
