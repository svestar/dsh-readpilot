# 长笔记

- **ID：** FTR-020
- **名称：** 长笔记
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`；`src/host/api.ts`；`src/host/modules/library/service.ts`；`src/client/modules/notes/use-long-notes.ts`；`src/client/modules/notes/LongNotesView.ts`；`src/client/modules/markdown/DshMarkdown.ts`；`src/host/modules/notes/note-file-handlers.ts`（`createNoteFileHandlers`）；`src/host/modules/library/book.ts`（`scanLibrary`）；`src/client/modules/notes/note-resource.ts`（`parseNoteResource`、`buildNoteResource`）；`src/host/modules/notes/files/open.ts`（`externalOpenCommand`）
- **测试：** `tests/note-files.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`；`tests/note-resource.test.ts`

## 行为

长笔记保存在书库工作区的可见目录 `<library>/notes/`。首次创建写入 `.dsh-readpilot-notes` 标记，`scanLibrary` 据此跳过 `notes` 目录。每本书一个子目录 `<书名 slug>-<bookId 前 8 位>`，`.book.json` 记录 `bookId`；`book.md` 是整书笔记，其余 `.md` 是主题笔记。front-matter 记录 `id/kind/title/bookId/created/updated`，不生成 `index.md`，索引由 Host 扫描构建。

右栏“长笔记”显示笔记列表与新建按钮；点开弹出只读预览，编辑用“外部编辑器”按系统关联打开。预览提供刷新、历史、删除、返回，正文用 DSH Markdown，经 note 资源流每 2 秒刷新，无 `useResource` 时手动刷新。划线、批注、书签与短笔记仍走 FTR-008/FTR-018 的 JSON 存储，显示在“笔记”标签。面板可见时每 4 秒比对草稿，隐藏时停止（见 FTR-085）。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `createNoteFileStore` | `src/host/modules/notes/files/store.ts:createNoteFileStore` | 长笔记的 list/read/create/write/remove 与历史快照 |
| `parseFrontMatter` / `serializeNote` | `src/host/modules/notes/files/store.ts:parseFrontMatter`；`serializeNote` | 读写 front-matter 与正文 |
| `openNoteFile` / `externalOpenCommand` | `src/host/api.ts:openNoteFile`；`src/host/modules/notes/files/open.ts:externalOpenCommand` | 校验笔记路径并按平台选择打开命令 |
| `useLongNotes` | `src/client/modules/notes/use-long-notes.ts:useLongNotes` | 列表、编辑器、保存、冲突、删除、历史与外部打开状态 |
| `LongNotes` | `src/client/modules/notes/LongNotesView.ts:LongNotes` | 长笔记标签的列表、编辑器、历史与导出区 |

## 约束与失败行为

没有书库路径时 `noteFiles` 返回 `no-library`。`bookId` 只允许 `[A-Za-z0-9_-]{1,64}`；标题 ≤80 字符，正文 ≤200000 字符；文件名中的路径分隔符与 Windows 保留名会被替换。写入限制在 `notes/` 内，`path` 相对书库根解析。`write` 的 `baseHash` 与当前文件不一致时返回 `note-conflict`，不覆盖；整书笔记重复创建返回 `note-exists`。覆盖前把旧内容写入 `.history/<noteId>/`，最多 10 份。面板只读预览；外部改文件后，伴读应用草稿 `baseHash` 不一致时返回 `note-conflict`。外部编辑器只打开已存在的当前笔记文件，失败返回 `open-failed` 且不改文件；Windows 走 ShellExecute，不用只定位资源管理器的 `explorer.exe`。长笔记默认不进上下文；开启后由 [FTR-021](FTR-021-note-context.md) 注入。伴读写操作只生成 [FTR-022](FTR-022-note-drafts.md) 草稿；历史见 [FTR-025](FTR-025-note-history.md)，导出见 [FTR-024](FTR-024-note-export.md)。

## 验收与测试

- 正常路径：创建主题笔记后出现 marker、书籍目录与 front-matter 文件，列表返回标题、hash 与大小（`note_file_create_and_list`）。
- 正常路径：带 `baseHash` 保存成功并留下历史，旧 hash 再保存返回冲突（`note_file_write_conflict_and_history`）。
- 正常路径：整书笔记固定为 `book.md`，重复创建被拒绝，删除后列表为空（`note_file_book_note_and_remove`）。
- 边界：标题分隔符不会逃出目录（`note_file_title_sanitized`）。
- 边界：Windows 外部打开走 ShellExecute 而非资源管理器（`external_open_uses_shell_execute_on_windows`）。
- 正常路径：活动笔记资源地址可往返书与笔记 id，其他协议/形状返回 null（`note_resource_roundtrips_book_and_note`）。
