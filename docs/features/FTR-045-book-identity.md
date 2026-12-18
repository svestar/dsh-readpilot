# 书籍身份与迁移

- **ID：** FTR-045
- **名称：** 书籍身份与迁移
- **状态：** active
- **代码：** `src/host/modules/library/book.ts`（`contentKeyFor`、`scanLibrary`、`Book`）；`src/host/modules/library/index-store.ts`（`reconcileBooks`、`deleteLibraryRecord`）；`src/host/app.ts`（`libraryBooks`）；`src/host/api.ts`（`deleteDuplicate`）；`src/client/modules/library/LibraryView.ts`（`DuplicateDialog`、`Library`）；`src/client/modules/library/use-library-actions.ts`（`deleteDuplicate`）
- **测试：** `tests/library-index.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

书库扫描对 EPUB 按全文 SHA-256、其他格式按大小与首尾各 64 KiB 的 SHA-256 计算 `contentKey`。`bookId` 由路径生成，批注、进度与会话无须迁移。

`$DSH_HOME/dsh-readpilot/library-index.json` 保存 `bookId`、`contentKey`、路径、标题、格式、大小/时间。扫描优先按路径复用；路径不在但 `contentKey` 命中视为改名/移动，复用旧 `bookId` 并更新路径，批注、进度、长笔记与记忆继续关联同一本书。同路径内容变化保留 `bookId`，只更新 `contentKey`。

同内容多路径不自动合并：先扫描到者为主，其余标 `duplicateOf`；有副本时头部显示“处理副本”按钮，弹窗列组；删除其一：

- 删除副本：删除该副本文件并移除索引记录，保留主记录；
- 删除主记录：剩余副本无用户数据时提升为主记录并沿用原 `bookId`，保留批注/进度；已有数据时拒绝；
- 任何删除需弹窗二次确认；文件永久删除，不进回收站；
- 副本自身有批注、进度、会话、标签、评分或长笔记则拒绝；删主记录时检查剩余副本数据。

索引缺失/损坏/版本不符回退空索引；其他读取 I/O 错误上抛且不覆盖记录。读取失败跳过，不阻塞其余。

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

指纹仅识别内容，不读元数据；非 EPUB 首尾采样可能碰撞，不用于安全校验。删除仅限书库内文件，越界返回 `invalid-path`；被删除书有批注、进度、会话、标签、评分或长笔记返回 `duplicate-has-data`；非副本 `not-duplicate`。主记录删除后剩余副本继承原 `bookId` 与批注/进度，自身数据不迁移（有数据已拒绝）。索引不随删除立即清理，同内容重现可复用原 `bookId`。扫描提交前校验 generation，失效旧扫描不写回；整组删除（读索引、选目标、查数据、删文件、写索引）在 `library-index:<dataDir>` 队列内串行，并发删除同组主记录与副本只成功一个且不留悬空记录。

## 验收与测试

- 首尾采样只依赖内容，不依赖路径，内容变化指纹变化（`content_key_ignores_path_and_changes_with_content`）。
- 改名后复用 bookId，批注仍可读（`rename_reuses_book_id`、`rename_preserves_book_id_and_notes`）。
- 同内容副本被标记（`duplicate_content_is_marked`）。
- 删副本后主记录保留且文件移除（`duplicate_copy_can_be_deleted`）。
- 删主记录时剩余副本继承 bookId，批注仍可读（`delete_primary_promotes_copy_and_keeps_notes`）。
- 边界：副本有用户数据时拒绝删除（`duplicate_with_user_data_cannot_delete`）。
- 边界：索引损坏时回退空索引（`corrupt_index_rebuilds_empty`）。
- 边界：索引读取 I/O 错误向上抛且不覆盖记录（`library_index_read_io_error_propagates`）。
- invalidate 后旧扫描不提交（`invalidate_discards_stale_scan_commit`）。
- 并发扫描与删除保留原 bookId（`scan_reloads_latest_index_inside_queue`、`delete_duplicate_merges_latest_index`、`concurrent_delete_and_scan_keep_remaining_book_id`）。
- 并发：同时删主记录与副本只留一个文件与记录（`concurrent_duplicate_deletes_keep_one_record`）。
