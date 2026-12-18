# 书籍身份与迁移

- **ID：** FTR-045
- **名称：** 书籍身份与迁移
- **状态：** active
- **代码：** `src/host/modules/library/book.ts`（`contentKeyFor`、`scanLibrary`、`Book`）；`src/host/modules/library/index-store.ts`（`reconcileBooks`、`deleteLibraryRecord`）；`src/host/app.ts`（`libraryBooks`）；`src/host/api.ts`（`deleteDuplicate`）；`src/client/modules/library/LibraryView.ts`（`DuplicateDialog`、`Library`）；`src/client/modules/library/use-library-actions.ts`（`deleteDuplicate`）
- **测试：** `tests/library-index.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

扫描 EPUB、TXT/MD 全文 SHA-256，PDF 大小+首尾 64 KiB 哈希为 `contentKey`；`bookId` 取路径。版本 1：旧采样键失配回退旧算法，命中写回全量键并保留 `bookId`。

`$DSH_HOME/dsh-readpilot/library-index.json` 存身份与元数据。`reconcileBooks` 两步：先按同路径、精确键、旧采样键改名解析 `bookId` 并迁移、暂存原 `duplicateOf`；再按精确 `contentKey` 重建主副本，目标缺失或内容不同即清空。旧键不参与相等与主副本；同路径保留 `bookId`，内容替换清副本关系。

旧键按需计算：仅无同路径/精确记录的待迁移候选才读；超 `MAX_LEGACY_KEY_BYTES` 跳过并记入 `legacyKeysSkipped`。

同内容不合并：先扫描者为主，其余标 `duplicateOf`；“处理副本”弹窗删副本删文件与索引，删主提升无数据副本并沿用 `bookId` 与数据否则拒绝；删除需确认、永久；副本有数据拒绝，删主同查剩余副本。

索引缺失/损坏/版本不符回退空索引；读 I/O 错误上抛；读取失败跳过。

## 接口与代码映射

| 入口/符号 | 位置 |
|---|---|
| `contentKeyFor`、`scanLibrary` | `src/host/modules/library/book.ts:contentKeyFor`、`scanLibrary` |
| `reconcileBooks`、`deleteLibraryRecord` | `src/host/modules/library/index-store.ts:reconcileBooks`、`deleteLibraryRecord` |
| `deleteDuplicate` | `src/host/api.ts:deleteDuplicate` |
| `DuplicateDialog`、`Library` | `src/client/modules/library/LibraryView.ts:DuplicateDialog`、`Library` |

## 约束与失败行为

指纹不读元数据；PDF 采样可能碰撞，不作安全校验；旧采样键仅迁移与旧备份回退，扫描默认不算。删除限书库，越界 `invalid-path`；被删书有批注、进度、会话、标签、评分或长笔记报 `duplicate-has-data`，非副本 `not-duplicate`。删主提升无数据副本；索引随删除保留，同内容重现复用 `bookId`。失效旧扫描不提交；删除按 `library-index:<dataDir>` 串行，并发删主/副本只成一个。

## 验收与测试

- 身份：（`content_key_ignores_path_and_changes_with_content`）（`epub_content_key_hashes_full_content`）（`text_content_key_hashes_full_content`）（`legacy_epub_index_record_keeps_book_id_after_rename`）（`legacy_text_index_record_keeps_book_id_after_rename`）（`legacy_sampled_collision_does_not_create_duplicates`）（`legacy_path_migration_preserves_duplicate_without_primary_flip`）（`legacy_rename_reuses_book_id_without_duplicate_from_legacy_match`）（`legacy_primary_rename_with_copy_in_place_keeps_roles`）（`replaced_primary_content_clears_dependent_duplicate`）（`legacy_key_skipped_for_oversized_file`）（`rename_reuses_book_id`）（`rename_preserves_book_id_and_notes`）（`large_markdown_middle_change_rebuilds_cache_and_search`）。
- 副本：（`duplicate_content_is_marked`）（`duplicate_copy_can_be_deleted`）（`delete_primary_promotes_copy_and_keeps_notes`）（`duplicate_with_user_data_cannot_delete`）（`concurrent_duplicate_deletes_keep_one_record`）。
- 索引：（`corrupt_index_rebuilds_empty`）（`library_index_read_io_error_propagates`）（`invalidate_discards_stale_scan_commit`）（`scan_reloads_latest_index_inside_queue`）（`delete_duplicate_merges_latest_index`）（`concurrent_delete_and_scan_keep_remaining_book_id`）。
