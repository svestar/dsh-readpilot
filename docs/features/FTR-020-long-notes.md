# 长笔记

- **ID：** FTR-020
- **名称：** 长笔记
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`；`src/host/api.ts`；`src/host/modules/library/service.ts`；`src/client/modules/notes/use-long-notes.ts`；`src/client/modules/notes/LongNotesView.ts`；`src/client/modules/markdown/DshMarkdown.ts`；`src/host/modules/notes/note-file-handlers.ts`（`createNoteFileHandlers`）；`src/host/modules/library/book.ts`（`scanLibrary`）；`src/client/modules/notes/note-resource.ts`（`parseNoteResource`、`buildNoteResource`）；`src/host/modules/notes/files/open.ts`（`externalOpenCommand`）
- **测试：** `tests/note-files.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/note-resource.test.ts`

## 行为

长笔记存 `<library>/notes/`，首建写 `.dsh-readpilot-notes` 供 `scanLibrary` 跳过；子目录 `<书名 slug>-<bookId 前 8>` 的 `.book.json` 记 `bookId`，`book.md` 为整书，其余为主题，front-matter 记 `id/kind/title/bookId/created/updated`，无索引。

右栏“长笔记”列出、新建与只读预览，编辑用外部编辑器打开；预览含刷新、历史、删除、返回，正文用 DSH Markdown 经 note 资源流每 2 秒刷新。短笔记见 FTR-008/018，草稿 FTR-085。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createNoteFileStore` | `src/host/modules/notes/files/store.ts:createNoteFileStore` | 读写与历史 |
| `openNoteFile` / `externalOpenCommand` | `src/host/api.ts:openNoteFile`；`src/host/modules/notes/files/open.ts:externalOpenCommand` | 路径与打开 |
| `useLongNotes` | `src/client/modules/notes/use-long-notes.ts:useLongNotes` | 列表、冲突、历史 |

## 约束与失败行为

无书库报 `no-library`。`bookId` 限 `[A-Za-z0-9_-]{1,64}`；标题 ≤80、正文 ≤200000；分隔符与保留名替换；写入限 `notes/` 内，`path` 相对书库根。`write` 的 `baseHash` 不一致报 `note-conflict`；整书重复报 `note-exists`。`create`/`write`/`remove`/`restore`/`restoreHistory` 按书串行：同名并发得不同名，整书并发仅一成功，同 `baseHash` 并发写仅一成功；恢复被占报 `note-exists` 留新笔记。旧内容存 `.history/<noteId>/` 最多 10 份；刷新比较 `size`/`hash`，聚焦保留历史展开。面板只读；外部改后草稿 `baseHash` 不一致报 `note-conflict`。外部编辑器只开当前文件，失败报 `open-failed`；Windows 走 ShellExecute 非 explorer。默认不进上下文，开启见 [FTR-021](FTR-021-note-context.md)；伴读写只出 [FTR-022](FTR-022-note-drafts.md) 草稿；历史见 [FTR-025](FTR-025-note-history.md)，导出见 [FTR-024](FTR-024-note-export.md)。

## 验收与测试

- 正常路径：主题笔记生成 marker、目录与 front-matter，含标题/hash/大小（`note_file_create_and_list`）。
- 正常路径：带 `baseHash` 保存留历史，旧 hash 冲突（`note_file_write_conflict_and_history`）。
- 正常路径：整书固定 `book.md`，重创建被拒，删除后空（`note_file_book_note_and_remove`）。
- 边界：标题分隔符不逃出目录（`note_file_title_sanitized`）。
- 正常路径：并发同名得两文件，整书并发一成功（`note_file_concurrent_create_uses_distinct_names`）。
- 边界：同 `baseHash` 并发写一成功（`note_file_concurrent_write_conflicts_on_stale_hash`）。
- 边界：恢复被占拒绝并留新笔记（`note_file_restore_rejects_occupied_name`）。
- 正常路径：空闲名恢复成功（`note_file_restore_writes_when_name_free`）。
- 边界：带扩展名保留名看首个点前 stem（`note_file_reserved_name_with_extension_is_replaced`）。
- 正常路径：改 size/hash 后刷新更新列表（`long_notes_refresh_updates_size_and_hash`）。
- 边界：聚焦刷新保留历史展开（`long_notes_focus_refresh_keeps_history_open`）。
- 边界：Windows 外部打开走 ShellExecute（`external_open_uses_shell_execute_on_windows`）。
- 正常路径：笔记资源地址往返书与 id（`note_resource_roundtrips_book_and_note`）。
