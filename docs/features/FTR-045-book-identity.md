# 书籍身份与迁移

- **ID：** FTR-045
- **名称：** 书籍身份与迁移
- **状态：** active
- **代码：** `src/host/modules/library/book.ts`（`contentKeyFor`、`scanLibrary`、`Book`）；`src/host/modules/library/index-store.ts`（`reconcileBooks`、`deleteLibraryRecord`）；`src/host/app.ts`（`libraryBooks`）；`src/host/api.ts`（`deleteDuplicate`）；`src/client/modules/library/LibraryView.ts`（`DuplicateDialog`、`Library`）；`src/client/modules/library/use-library-actions.ts`（`deleteDuplicate`）
- **测试：** `tests/library-index.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

EPUB/TXT/MD 全文 SHA-256，PDF 大小+首尾 64KiB 哈希为 `contentKey`；`bookId` 取路径；旧键失配写回全量键保留 `bookId`。

`library-index.json` 存身份/元数据。`reconcileBooks` 两遍：先按同路径/精确键/旧采样键解析 `bookId` 暂存 `duplicateOf`；再按精确键重建主副本，任一侧未扫描保留其关系，双方确认不同才清。同路径保留 `bookId`，替换清副本关系。

旧键仅全量哈希且无同路径/精确记录时按大小跨格式计算；超 `MAX_LEGACY_KEY_BYTES` 记 `legacyKeysSkipped`。

同内容不合并：先扫描为主，余标 `duplicateOf`；处理副本删副本与索引（确认）；删主提升无数据副本沿用 `bookId`/数据，否则拒绝。

索引缺失/损坏/版本不符回退空；I/O 错误上抛；读取失败跳过。

## 接口与代码映射

| 入口/符号 | 位置 |
|---|---|
| `contentKeyFor`、`scanLibrary` | `src/host/modules/library/book.ts:contentKeyFor`、`scanLibrary` |
| `reconcileBooks`、`deleteLibraryRecord` | `src/host/modules/library/index-store.ts:reconcileBooks`、`deleteLibraryRecord` |
| `deleteDuplicate` | `src/host/api.ts:deleteDuplicate` |
| `DuplicateDialog`、`Library` | `src/client/modules/library/LibraryView.ts:DuplicateDialog`、`Library` |

## 约束与失败行为

不读元数据；PDF 可碰撞；旧键仅迁移/旧备份。删除限书库，越界 `invalid-path`；有数据副本 `duplicate-has-data`、非副本 `not-duplicate`；索引保留、重现复用 `bookId`；失效扫描不提交；删除串行。

## 验收与测试

- 身份：（`content_key_ignores_path_and_changes_with_content`）（`epub_content_key_hashes_full_content`）（`text_content_key_hashes_full_content`）（`legacy_epub_index_record_keeps_book_id_after_rename`）（`legacy_text_index_record_keeps_book_id_after_rename`）（`legacy_sampled_collision_does_not_create_duplicates`）（`legacy_path_migration_preserves_duplicate_without_primary_flip`）（`legacy_rename_reuses_book_id_without_duplicate_from_legacy_match`）（`legacy_primary_rename_with_copy_in_place_keeps_roles`）（`replaced_primary_content_clears_dependent_duplicate`）（`legacy_key_skipped_for_oversized_file`）（`legacy_text_rename_to_markdown_keeps_book_id`）（`unscanned_legacy_duplicate_keeps_relation_until_rescan`）（`unscanned_side_keeps_duplicate_relation_both_directions`）（`scanned_content_change_clears_duplicate_relation`）（`rename_reuses_book_id`）（`rename_preserves_book_id_and_notes`）（`large_markdown_middle_change_rebuilds_cache_and_search`）。
- 副本：（`duplicate_content_is_marked`）（`duplicate_copy_can_be_deleted`）（`delete_primary_promotes_copy_and_keeps_notes`）（`duplicate_with_user_data_cannot_delete`）（`concurrent_duplicate_deletes_keep_one_record`）。
- 索引：（`corrupt_index_rebuilds_empty`）（`library_index_read_io_error_propagates`）（`invalidate_discards_stale_scan_commit`）（`scan_reloads_latest_index_inside_queue`）（`delete_duplicate_merges_latest_index`）（`concurrent_delete_and_scan_keep_remaining_book_id`）。
