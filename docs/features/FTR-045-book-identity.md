# 书籍身份与迁移

- **ID：** FTR-045
- **名称：** 书籍身份与迁移
- **状态：** active
- **代码：** `src/host/modules/library/book.ts`（`contentKeyFor`、`scanLibrary`、`Book`）；`src/host/modules/library/index-store.ts`（`reconcileBooks`、`deleteLibraryRecord`）；`src/host/app.ts`（`libraryBooks`）；`src/host/api.ts`（`deleteDuplicate`）；`src/client/modules/library/LibraryView.ts`（`DuplicateDialog`、`Library`）；`src/client/modules/library/use-library-actions.ts`（`deleteDuplicate`）
- **测试：** `tests/library-index.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

扫描 EPUB、TXT/MD 全文 SHA-256，PDF 大小+首尾 64 KiB 哈希生成 `contentKey`；`bookId` 取路径。版本 1：旧采样键失配回退旧算法，命中写回全量键并保留 `bookId`。

`$DSH_HOME/dsh-readpilot/library-index.json` 存 `bookId`、`contentKey`、路径与元数据。扫描按路径优先复用；无路径但精确 `contentKey` 命中视为改名，复用 `bookId`、写回新键与路径并关联数据。旧采样键只用于旧记录改名/移动迁移，不参与相等、主副本、`duplicateOf` 判定；同路径迁移仅当目标同一全量键时保留副本，内容替换清空；同路径保留 `bookId`。

同内容多路径不合并：先扫描者为主，其余标 `duplicateOf`；头部“处理副本”弹窗列组：

- 删副本：删文件与索引；
- 删主记录：提升无数据副本并沿用 `bookId` 与数据，否则拒绝；
- 删除需确认，永久删除；
- 副本有数据拒绝；删主同查剩余副本。

索引缺失/损坏/版本不符回退空索引；读 I/O 错误上抛；读取失败跳过。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `contentKeyFor` | `src/host/modules/library/book.ts:contentKeyFor` | 指纹 |
| `scanLibrary` | `src/host/modules/library/book.ts:scanLibrary` | 扫描 |
| `reconcileBooks` | `src/host/modules/library/index-store.ts:reconcileBooks` | 调和 |
| `deleteDuplicate` | `src/host/api.ts:deleteDuplicate` | 删除 |
| `deleteLibraryRecord` | `src/host/modules/library/index-store.ts:deleteLibraryRecord` | 记录 |
| `DuplicateDialog` | `src/client/modules/library/LibraryView.ts:DuplicateDialog` | 弹窗 |
| `Library` | `src/client/modules/library/LibraryView.ts:Library` | 入口 |

## 约束与失败行为

指纹不读元数据；PDF 采样可能碰撞，不作安全校验；其余不采样。旧采样键仅迁移与旧备份回退。删除限书库，越界 `invalid-path`；被删书有批注、进度、会话、标签、评分或长笔记报 `duplicate-has-data`，非副本 `not-duplicate`。删主提升无数据副本；索引随删除保留，同内容重现复用 `bookId`。失效旧扫描不提交；删除按 `library-index:<dataDir>` 串行，并发删主/副本只成一个。

## 验收与测试

- 身份：（`content_key_ignores_path_and_changes_with_content`）（`epub_content_key_hashes_full_content`）（`text_content_key_hashes_full_content`）（`legacy_epub_index_record_keeps_book_id_after_rename`）（`legacy_text_index_record_keeps_book_id_after_rename`）（`legacy_sampled_collision_does_not_create_duplicates`）（`legacy_path_migration_preserves_duplicate_without_primary_flip`）（`legacy_rename_reuses_book_id_without_duplicate_from_legacy_match`）（`rename_reuses_book_id`）（`rename_preserves_book_id_and_notes`）（`large_markdown_middle_change_rebuilds_cache_and_search`）。
- 副本：（`duplicate_content_is_marked`）（`duplicate_copy_can_be_deleted`）（`delete_primary_promotes_copy_and_keeps_notes`）（`duplicate_with_user_data_cannot_delete`）（`concurrent_duplicate_deletes_keep_one_record`）。
- 索引：（`corrupt_index_rebuilds_empty`）（`library_index_read_io_error_propagates`）（`invalidate_discards_stale_scan_commit`）（`scan_reloads_latest_index_inside_queue`）（`delete_duplicate_merges_latest_index`）（`concurrent_delete_and_scan_keep_remaining_book_id`）。
