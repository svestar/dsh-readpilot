# 长笔记

- **ID：** FTR-020
- **名称：** 长笔记
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`；`src/host/api.ts`；`src/host/modules/library/service.ts`；`src/client/modules/notes/use-long-notes.ts`；`src/client/modules/notes/LongNotesView.ts`；`src/client/modules/markdown/DshMarkdown.ts`；`src/host/modules/notes/note-file-handlers.ts`（`createNoteFileHandlers`）；`src/host/modules/library/book.ts`（`scanLibrary`）；`src/client/modules/notes/note-resource.ts`（`parseNoteResource`、`buildNoteResource`）；`src/host/modules/notes/files/open.ts`（`externalOpenCommand`）
- **测试：** `tests/note-files.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/note-resource.test.ts`

## 行为

长笔记存 `<library>/notes/`，首建写 `.dsh-readpilot-notes` 供 `scanLibrary` 跳过；子目录 `<书名 slug>-<bookId 前 8>` 的 `.book.json` 记 `bookId`，`book.md` 为整书，其余主题；front-matter 记 `id/kind/title/bookId/created/updated`，无索引。

右栏“长笔记”列表、新建、只读预览，编辑走外部编辑器；预览含刷新/历史/删除/返回，正文经 DSH Markdown note 资源流每 2 秒刷新。短笔记 FTR-008/018，草稿 FTR-085。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createNoteFileStore` | `src/host/modules/notes/files/store.ts:createNoteFileStore` | 读写/历史 |
| `openNoteFile` / `externalOpenCommand` | `src/host/api.ts:openNoteFile`；`src/host/modules/notes/files/open.ts:externalOpenCommand` | 路径与打开 |

## 约束与失败行为

无书库报 `no-library`。`bookId` 限 `[A-Za-z0-9_-]{1,64}`；标题 ≤80、正文 ≤200000；分隔符与保留名替换；写入限 `notes/` 内，`path` 相对书库根。`write` 的 `baseHash` 不一致报 `note-conflict`；整书重复报 `note-exists`。`create`/`write`/`remove`/`restore`/`restoreHistory` 按书串行：同名并发不同名，整书并发仅一成功，同 `baseHash` 并发写仅一成功。恢复双向查 id/文件名占用：他文档占用报 `note-exists` 留现状；同文档（同 id/kind/`createdAt`）先存历史并改回原 `fileName`，不产生重复 id。旧内容存 `.history/<noteId>/` 最多 10 份；刷新比较 `size`/`hash`，聚焦保留历史展开。面板只读；外部改后草稿 `baseHash` 不一致报 `note-conflict`。外部编辑器只开当前文件，失败报 `open-failed`；Windows 走 ShellExecute 非 explorer。默认不进上下文（FTR-021）；伴读写只出草稿（FTR-022）；历史见 FTR-025，导出见 FTR-024。

## 验收与测试

- 正常路径：主题笔记落盘（`note_file_create_and_list`）。
- 正常路径：留历史，旧 hash 冲突（`note_file_write_conflict_and_history`）。
- 正常路径：整书 `book.md`，重建被拒（`note_file_book_note_and_remove`）。
- 边界：标题分隔符不越界（`note_file_title_sanitized`）。
- 正常路径：并发同名/整书互斥（`note_file_concurrent_create_uses_distinct_names`）。
- 边界：同 `baseHash` 一成功（`note_file_concurrent_write_conflicts_on_stale_hash`）。
- 边界：同名占用恢复被拒（`note_file_restore_rejects_occupied_name`）。
- 边界：整书重建后恢复被拒（`note_file_restore_rejects_recreated_book_note`）。
- 边界：改名后恢复单份并留史（`note_file_restore_after_title_rename_keeps_single_id_and_history`）。
- 边界：改名后旧名被占被拒（`note_file_restore_rejects_name_occupied_after_title_rename`）。
- 正常路径：空闲名恢复成功（`note_file_restore_writes_when_name_free`）。
- 边界：保留名处理（`note_file_reserved_name_with_extension_is_replaced`）。
- 正常路径：刷新比较 size/hash（`long_notes_refresh_updates_size_and_hash`）。
- 边界：聚焦刷新保留历史展开（`long_notes_focus_refresh_keeps_history_open`）。
- 边界：Windows 外部打开走 ShellExecute（`external_open_uses_shell_execute_on_windows`）。
- 正常路径：资源地址往返书与 id（`note_resource_roundtrips_book_and_note`）。
