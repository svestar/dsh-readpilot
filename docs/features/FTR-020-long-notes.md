# 长笔记

- **ID：** FTR-020
- **名称：** 长笔记
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`；`src/host/api.ts`；`src/host/modules/library/service.ts`；`src/client/modules/notes/use-long-notes.ts`；`src/client/modules/notes/LongNotesView.ts`；`src/client/modules/markdown/DshMarkdown.ts`；`src/host/modules/notes/note-file-handlers.ts`（`createNoteFileHandlers`）；`src/host/modules/library/book.ts`（`scanLibrary`）；`src/client/modules/notes/note-resource.ts`（`parseNoteResource`、`buildNoteResource`）；`src/host/modules/notes/files/open.ts`（`externalOpenCommand`）
- **测试：** `tests/note-files.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/note-resource.test.ts`

## 行为

长笔记存 `<library>/notes/`，首建写 `.dsh-readpilot-notes` 供 `scanLibrary` 跳过；子目录 `<书名 slug>-<bookId 前8>` 的 `.book.json` 记 `bookId`，`book.md` 整书、其余主题；front-matter 记 `id/kind/title/bookId/docId/created/updated`。

右栏列表/新建/只读预览，编辑走外部编辑器；预览含刷新/历史/删除/返回，正文每2秒经 note 资源刷新。短笔记 FTR-008/018，草稿 FTR-085。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createNoteFileStore` | `src/host/modules/notes/files/store.ts:createNoteFileStore` | 读写/历史 |
| `openNoteFile` / `externalOpenCommand` | `src/host/api.ts:openNoteFile`；`src/host/modules/notes/files/open.ts:externalOpenCommand` | 路径与打开 |

## 约束与失败行为

无书库 `no-library`。`bookId` 限 `[A-Za-z0-9_-]{1,64}`；标题≤80、正文≤200000；分隔符/保留名替换，限 `notes/`。`baseHash` 不符报 `note-conflict`，整书重复报 `note-exists`；写按书串行：同名并发分开、整书一成功、同 `baseHash` 并发一成功。恢复占用报 `note-exists`；同文档须同 id/kind/`createdAt`/`docId`，先写历史并改回 `fileName`，不重复 id；重建（含同毫秒）非同一文档。历史存 `.history/<noteId>/` 最多10份，`.doc` 绑 `docId`；删除笔记清历史目录；缺 `docId` 从 `.doc` 恢复代次并写回，旧格式仅旧笔记可见，重建不可见/恢复。原子写失败清 `.tmp`；刷新比 `size`/`hash`，聚焦保留历史；面板只读；外部改后草稿不符报 `note-conflict`；外部打开失败报 `open-failed`，Windows 走 ShellExecute 非 explorer。默认不进上下文（FTR-021）；伴读写只出草稿（FTR-022）；历史/导出 FTR-025/024。

## 验收与测试

- 正常：落盘/留史/冲突/整书重建被拒（`note_file_create_and_list`、`note_file_write_conflict_and_history`、`note_file_book_note_and_remove`）；并发同名/整书互斥/同 `baseHash` 一成功（`note_file_concurrent_create_uses_distinct_names`、`note_file_concurrent_write_conflicts_on_stale_hash`）；空闲名恢复/刷新/聚焦/资源（`note_file_restore_writes_when_name_free`、`long_notes_refresh_updates_size_and_hash`、`long_notes_focus_refresh_keeps_history_open`、`note_resource_roundtrips_book_and_note`）。
- 边界：标题分隔符/保留名（`note_file_title_sanitized`、`note_file_reserved_name_with_extension_is_replaced`）；恢复（`note_file_restore_rejects_occupied_name`、`note_file_restore_after_title_rename_keeps_single_id_and_history`、`note_file_restore_rejects_name_occupied_after_title_rename`、`note_file_restore_rejects_recreated_book_note`、`note_file_restore_rejects_same_millisecond_recreated_book_note`、`note_file_legacy_front_matter_keeps_history_and_restore`）；剥离 `docId` 后历史可用且写入/恢复写回代次（`note_file_recovers_doc_id_from_history_binding`）；Windows 外部打开（`external_open_uses_shell_execute_on_windows`）。
- 失败：原子写失败清临时文件（`note_file_atomic_write_cleans_temp_after_failed_rename`）。
