# 长笔记

- **ID：** FTR-020
- **名称：** 长笔记
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`；`src/host/api.ts`；`src/host/modules/library/service.ts`；`src/client/modules/notes/use-long-notes.ts`；`src/client/modules/notes/LongNotesView.ts`；`src/client/modules/markdown/DshMarkdown.ts`；`src/host/modules/notes/note-file-handlers.ts`（`createNoteFileHandlers`）；`src/host/modules/library/book.ts`（`scanLibrary`）；`src/client/modules/notes/note-resource.ts`（`parseNoteResource`、`buildNoteResource`）；`src/host/modules/notes/files/open.ts`（`externalOpenCommand`）
- **测试：** `tests/note-files.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/note-resource.test.ts`

## 行为

长笔记存于 `<library>/notes/`，首次创建写 `.dsh-readpilot-notes` 标记供 `scanLibrary` 跳过。每书一子目录 `<书名 slug>-<bookId 前 8 位>`，`.book.json` 记 `bookId`；`book.md` 整书笔记，其余 `.md` 主题笔记。front-matter 记 `id/kind/title/bookId/created/updated`，不生成 `index.md`。

右栏“长笔记”提供列表、新建与只读预览，编辑用“外部编辑器”打开；预览支持刷新、历史、删除、返回，正文用 DSH Markdown，经 note 资源流每 2 秒刷新。短笔记走 FTR-008/FTR-018 JSON 存储。草稿比对见 FTR-085。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createNoteFileStore` | `src/host/modules/notes/files/store.ts:createNoteFileStore` | 笔记文件读写与历史 |
| `openNoteFile` / `externalOpenCommand` | `src/host/api.ts:openNoteFile`；`src/host/modules/notes/files/open.ts:externalOpenCommand` | 路径校验与平台打开命令 |
| `useLongNotes` | `src/client/modules/notes/use-long-notes.ts:useLongNotes` | 列表、编辑、保存、冲突、历史与外部打开 |
| `LongNotes` | `src/client/modules/notes/LongNotesView.ts:LongNotes` | 列表、编辑器、历史与导出 |

## 约束与失败行为

无书库路径返回 `no-library`。`bookId` 限 `[A-Za-z0-9_-]{1,64}`；标题 ≤80、正文 ≤200000 字符；路径分隔符与保留名替换；写入限 `notes/` 内，`path` 相对书库根。`write` 的 `baseHash` 不一致返回 `note-conflict` 不覆盖；整书笔记重复创建返回 `note-exists`。`create`/`write`/`remove`/`restore`/`restoreHistory` 按书串行：同名并发创建得不同名文件，整书笔记并发仅一成功，同 `baseHash` 并发写仅一成功；`restore` 目标名被占返回 `note-exists` 且保留新笔记。旧内容存 `.history/<noteId>/`，最多 10 份。面板只读；外部改文件后伴读草稿 `baseHash` 不一致返回 `note-conflict`。外部编辑器只开当前文件，失败返回 `open-failed` 不改文件；Windows 走 ShellExecute，不用 `explorer.exe`。长笔记默认不进上下文，开启由 [FTR-021](FTR-021-note-context.md) 注入；伴读写只生成 [FTR-022](FTR-022-note-drafts.md) 草稿；历史见 [FTR-025](FTR-025-note-history.md)，导出见 [FTR-024](FTR-024-note-export.md)。

## 验收与测试

- 正常路径：创建主题笔记生成 marker、目录与 front-matter，列表含标题、hash、大小（`note_file_create_and_list`）。
- 正常路径：带 `baseHash` 保存并留历史，旧 hash 冲突（`note_file_write_conflict_and_history`）。
- 正常路径：整书笔记固定 `book.md`，重复创建被拒，删除后空（`note_file_book_note_and_remove`）。
- 边界：标题分隔符不逃出目录（`note_file_title_sanitized`）。
- 正常路径：并发同名创建得两文件，整书并发仅一成功（`note_file_concurrent_create_uses_distinct_names`）。
- 边界：同 `baseHash` 并发写入仅一成功（`note_file_concurrent_write_conflicts_on_stale_hash`）。
- 边界：恢复时同名被占拒绝并保留新笔记（`note_file_restore_rejects_occupied_name`）。
- 正常路径：目标名空闲恢复成功（`note_file_restore_writes_when_name_free`）。
- 边界：Windows 外部打开走 ShellExecute（`external_open_uses_shell_execute_on_windows`）。
- 正常路径：活动笔记资源地址往返书与笔记 id（`note_resource_roundtrips_book_and_note`）。
