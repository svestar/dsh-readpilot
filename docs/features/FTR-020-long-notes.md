# 长笔记

- **ID：** FTR-020
- **名称：** 长笔记
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`；`src/host/api.ts`；`src/host/modules/library/service.ts`；`src/client/modules/notes/use-long-notes.ts`；`src/client/modules/notes/LongNotesView.ts`；`src/client/modules/markdown/DshMarkdown.ts`；`src/host/modules/notes/note-file-handlers.ts`（`createNoteFileHandlers`）；`src/host/modules/library/book.ts`（`scanLibrary`）；`src/client/modules/notes/note-resource.ts`（`parseNoteResource`、`buildNoteResource`）；`src/host/modules/notes/files/open.ts`（`externalOpenCommand`）
- **测试：** `tests/note-files.test.ts`；`tests/note-files-regressions.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/note-resource.test.ts`

## 行为

存 `<library>/notes/`，首建写标记供 `scanLibrary` 跳过；子目录 `.book.json` 记 `bookId`，`book.md` 整书、余主题；front-matter 记 `id/kind/title/bookId/docId/created/updated`。

右栏列表/新建/只读预览，外部编辑；预览含刷新/历史/删除/返回，正文每2秒经 note 刷新。短笔记 FTR-008/018，草稿 FTR-085。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createNoteFileStore` | `src/host/modules/notes/files/store.ts:createNoteFileStore` | 读写 |
| `openNoteFile` / `externalOpenCommand` | `src/host/api.ts:openNoteFile`；`src/host/modules/notes/files/open.ts:externalOpenCommand` | 打开 |

## 约束与失败行为

无书库 `no-library`。`bookId` 限 `[A-Za-z0-9_-]{1,64}`；标题≤80、正文≤200000；非法名替换，限 `notes/`。`baseHash` 不符 `note-conflict`，整书重复 `note-exists`；写按书串行。恢复占用 `note-exists`；同文档须同 id/kind/`createdAt`/`docId`，先写历史并改回 `fileName`；重建含同毫秒非同一文档。缺 `docId`、`.doc`/快照绑定见 FTR-025；单条读失败隔离且本轮不清理 orphan；删除两阶段可回滚，失败报 `invalid-note`。历史≤10；原子写清 tmp；刷新比 size/hash；面板只读；草稿不符 `note-conflict`；`open-failed`，Win ShellExecute。另见 FTR-021/022/024。

## 验收与测试

- 正常（`note_file_create_and_list`）（`note_file_write_conflict_and_history`）（`note_file_book_note_and_remove`）（`note_file_concurrent_create_uses_distinct_names`）（`note_file_concurrent_write_conflicts_on_stale_hash`）（`note_file_restore_writes_when_name_free`）（`long_notes_refresh_updates_size_and_hash`）（`long_notes_focus_refresh_keeps_history_open`）（`note_resource_roundtrips_book_and_note`）。
- 边界（`note_file_title_sanitized`）（`note_file_reserved_name_with_extension_is_replaced`）（`note_file_restore_rejects_occupied_name`）（`note_file_restore_after_title_rename_keeps_single_id_and_history`）（`note_file_restore_rejects_name_occupied_after_title_rename`）（`note_file_restore_rejects_recreated_book_note`）（`note_file_restore_rejects_same_millisecond_recreated_book_note`）（`note_file_legacy_front_matter_keeps_history_and_restore`）（`note_file_recovers_doc_id_from_history_binding`）（`external_open_uses_shell_execute_on_windows`）（`note_file_orphan_history_not_bound_after_external_rebuild`）（`note_file_prunes_history_without_note`）（`note_file_history_doc_errors_isolated_from_list_read_remove`）（`note_file_remove_keeps_note_when_history_cleanup_fails`）（`note_file_note_read_failure_keeps_history_and_recovers`）。
- 失败（`note_file_atomic_write_cleans_temp_after_failed_rename`）。
