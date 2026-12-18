# 书籍身份与迁移

- **ID：** FTR-045
- **名称：** 书籍身份与迁移
- **状态：** active
- **代码：** `src/host/modules/library/book.ts`（`contentKeyFor`、`scanLibrary`、`Book`）；`src/host/modules/library/index-store.ts`（`reconcileBooks`、`deleteLibraryRecord`）；`src/host/app.ts`（`libraryBooks`）；`src/host/api.ts`（`deleteDuplicate`）；`src/client/modules/library/LibraryView.ts`（`DuplicateDialog`、`Library`）；`src/client/modules/library/use-library-actions.ts`（`deleteDuplicate`）
- **测试：** `tests/library-index.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

书库扫描 EPUB 按全文 SHA-256、其他格式按大小与首尾各 64 KiB 的 SHA-256 计算 `contentKey`；`bookId` 由路径生成。版本仍为 1：旧采样键失配时回退旧算法，命中后写回全量键并保留 `bookId`。

`$DSH_HOME/dsh-readpilot/library-index.json` 保存 `bookId`、`contentKey`、路径与元数据。扫描优先按路径复用；路径不在但 `contentKey` 或 EPUB 旧采样键命中视为改名，复用旧 `bookId`、写回新键与路径，批注/进度/长笔记/记忆关联原书。同路径变更保留 `bookId` 只更新 `contentKey`。

同内容多路径不合并：先扫描到者为主，其余标 `duplicateOf`；有副本时头部“处理副本”弹窗列组；删除其一：

- 删副本：删文件并移除索引，保留主记录；
- 删主记录：无数据副本提升并沿用原 `bookId` 与数据，有数据拒绝；
- 删除需确认；文件永久删除，不进回收站；
- 副本自身有用户数据则拒绝；删主记录同样检查剩余副本。

索引缺失/损坏/版本不符回退空索引；其他读 I/O 错误上抛不覆盖；读取失败跳过。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `contentKeyFor` | `src/host/modules/library/book.ts:contentKeyFor` | 计算内容指纹 |
| `scanLibrary` | `src/host/modules/library/book.ts:scanLibrary` | 扫描并生成指纹与路径 ID |
| `reconcileBooks` | `src/host/modules/library/index-store.ts:reconcileBooks` | 复用/分配 bookId 并标副本 |
| `deleteDuplicate` | `src/host/api.ts:deleteDuplicate` | 删所选文件，必要时提升副本 |
| `deleteLibraryRecord` | `src/host/modules/library/index-store.ts:deleteLibraryRecord` | 删除索引记录 |
| `DuplicateDialog` | `src/client/modules/library/LibraryView.ts:DuplicateDialog` | 展示同组文件、确认与删除 |
| `Library` | `src/client/modules/library/LibraryView.ts:Library` | 副本按钮、徽标与弹窗入口 |

## 约束与失败行为

指纹不读元数据；非 EPUB 采样可能碰撞，不作安全校验；旧采样回退仅用于迁移，新键写全量指纹。删除仅限书库内文件，越界 `invalid-path`；被删书有批注、进度、会话、标签、评分或长笔记返回 `duplicate-has-data`，非副本 `not-duplicate`。删主记录后无数据副本继承 `bookId` 与数据；索引不随删除清理，同内容重现可复用 `bookId`。失效旧扫描不提交；整组删除在 `library-index:<dataDir>` 队列串行，并发删主/副本只成一个且无悬空。

## 验收与测试

- 指纹只依赖内容，内容变则变（`content_key_ignores_path_and_changes_with_content`）。
- EPUB 全文指纹随中间字节变化（`epub_content_key_hashes_full_content`）。
- 旧采样索引记录改名复用 bookId 并升级新键（`legacy_epub_index_record_keeps_book_id_after_rename`）。
- 改名复用 bookId，批注可读（`rename_reuses_book_id`、`rename_preserves_book_id_and_notes`）。
- 同内容副本被标记（`duplicate_content_is_marked`）。
- 删副本保留主记录并移除文件（`duplicate_copy_can_be_deleted`）。
- 删主记录后剩余副本继承 bookId 与批注（`delete_primary_promotes_copy_and_keeps_notes`）。
- 副本有用户数据拒绝删除（`duplicate_with_user_data_cannot_delete`）。
- 索引损坏回退空索引（`corrupt_index_rebuilds_empty`）。
- 索引读取 I/O 错误上抛且不覆盖（`library_index_read_io_error_propagates`）。
- invalidate 后旧扫描不提交（`invalidate_discards_stale_scan_commit`）。
- 并发扫描与删除保留 bookId（`scan_reloads_latest_index_inside_queue`、`delete_duplicate_merges_latest_index`、`concurrent_delete_and_scan_keep_remaining_book_id`）。
- 并发删主/副本只留一个文件与记录（`concurrent_duplicate_deletes_keep_one_record`）。
