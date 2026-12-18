# 笔记历史

- **ID：** FTR-025
- **名称：** 笔记历史
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`（`listHistory`、`readHistory`、`restoreHistory`、`removeHistory`、`clearHistory`）；`src/host/modules/notes/note-file-handlers.ts`（`createNoteFileHandlers`、`handleNoteFiles`）；`src/client/modules/notes/use-long-notes.ts`（`useLongNotes`）；`src/client/modules/notes/LongNotesView.ts`（`LongNotes`）
- **测试：** `tests/note-history.test.ts`；`tests/note-files-regressions.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

每次覆盖长笔记前，`note-files` 把旧文件存入 `<bookDir>/.history/<noteId>/<timestamp>-<random>.md`，最多 10 份；历史目录用 `.doc` 绑定 `docId`（原子写），新笔记随机生成。缺 `docId` 仅在 `.doc` 与快照 id/kind/createdAt/bookId/docId 相符时恢复代次，否则按 orphan 清理历史目录；无对应笔记的历史目录清理。`.doc` 内容非法或非 ENOENT 读取错误报 `invalid-note`，只影响历史操作，列表/读取/删除仍可用。绑定不符的目录不列出、不可读、不可恢复、不可删除或清空，新文档首次写入清空并接管。删除先清历史再删笔记，历史清理失败报 `invalid-note` 并保留笔记。只读预览“历史”按钮把正文换成历史列表，避免长文把入口压到底；列表显时间与字符数，支持恢复、删单条、清空该笔记历史。恢复前先写当前内容入历史，再原子写回快照；恢复后正文、标题与 `baseHash` 刷新，历史重载。删除/清空只移除快照，不改正文；恢复可再撤销，因恢复前内容已入历史。

历史只覆盖长笔记文件，不含短笔记、划线、书签、草稿、记忆；删除回收历史，重建整书笔记不继承旧历史；历史不参与书库扫描，也不导出。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `listHistory` | `src/host/modules/notes/files/store.ts:listHistory` | 按时间倒序列出快照，最多 10 条 |
| `readHistory` | `src/host/modules/notes/files/store.ts:readHistory` | 读取快照正文与原始内容 |
| `restoreHistory` | `src/host/modules/notes/files/store.ts:restoreHistory` | 先快照当前，再原子恢复所选版本 |
| `removeHistory` / `clearHistory` | `src/host/modules/notes/files/store.ts:removeHistory`；`src/host/modules/notes/files/store.ts:clearHistory` | 删除单条或清空当前笔记历史 |
| `handleNoteFiles` | `src/host/modules/notes/note-file-handlers.ts:handleNoteFiles` | `history` / `restore` / `historyRemove` / `historyClear` RPC，恢复后重建笔记上下文 |
| `useLongNotes` | `src/client/modules/notes/use-long-notes.ts:useLongNotes` | 历史展开、加载、恢复与错误状态 |
| `LongNotes` | `src/client/modules/notes/LongNotesView.ts:LongNotes` | 历史按钮、版本列表与恢复确认 |

## 约束与失败行为

历史 id 只接受 `<数字>-<十六进制>.md`，路径限对应历史目录。笔记不存在 `note-not-found`，快照不存在 `history-not-found`，非法 id `invalid-history`；`.doc` 非法或非 ENOENT 读取报 `invalid-note` 且不删历史。恢复/删除/清空仅用户触发且只处理当前笔记，不改当前正文。保留数量由 `maxHistory` 控制，默认 10。快照时间戳单调递增，同毫秒仍按写入顺序；历史响应校验序号与当前笔记 id，切换后旧响应不覆盖。恢复写快照原始字节，`updated` 随快照；当前内容先入历史不丢失。恢复与写入共用按书串行队列；并发恢复按序串行，前一结果也入历史。

## 验收与测试

- 正常（`note_history_list_read_restore`）（`note_history_remove_and_clear`）（`note_history_cleared_when_note_removed`）。
- 边界（`note_history_rejects_invalid_id_and_missing_note`）（`note_history_respects_max_history`）（`note_history_same_millisecond_keeps_write_order`）（`history_request_is_ignored_after_switching_notes`）（`note_history_concurrent_restore_is_serialized`）（`note_history_book_note_isolated_after_recreate`）（`note_history_bound_read_errors_propagate`）（`note_history_invalid_doc_marker_blocks_history_and_keeps_dir`）（`note_history_writes_doc_marker_atomically`）。
