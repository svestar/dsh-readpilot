# 笔记历史

- **ID：** FTR-025
- **名称：** 笔记历史
- **状态：** active
- **代码：** `src/host/modules/notes/files/store.ts`（`listHistory`、`readHistory`、`restoreHistory`、`removeHistory`、`clearHistory`）；`src/host/modules/notes/note-file-handlers.ts`（`createNoteFileHandlers`、`handleNoteFiles`）；`src/client/modules/notes/use-long-notes.ts`（`useLongNotes`）；`src/client/modules/notes/LongNotesView.ts`（`LongNotes`）
- **测试：** `tests/note-history.test.ts`；`tests/note-files-regressions.test.ts`；`tests/api-library.test.ts`；`tests/api-reading.test.ts`；`tests/api-notes.test.ts`；`tests/api-companion.test.ts`

## 行为

覆盖前把旧文件存入 `<bookDir>/.history/<noteId>/<timestamp>-<random>.md`，最多10份；目录用 `.doc` 原子绑定 `docId`，新笔记随机生成。缺 `docId` 仅 `.doc` 与快照身份相符才恢复代次，否则拒绝或清 orphan；无 `.doc` 的 legacy 历史须快照 `id/kind/bookId/createdAt` 与当前笔记一致，无身份快照不绑定。`.doc`/快照非法或非 ENOENT 读取报 `invalid-note`，只阻历史且不删目录；绑定失败不缓存元数据，恢复后重解析。绑定不符目录不列出/不可读/不可恢复/不可删除/不可清空，新文档首次写入清空接管。只读预览“历史”按钮切换正文为列表，列表显时间与字符数，支持恢复/删单条/清空。恢复前先快照当前再原子写回；恢复后正文、标题与 `baseHash` 刷新，历史重载。删除/清空只删快照不改正文；恢复可再撤销。

只覆盖长笔记文件，不含短笔记、划线、书签、草稿、记忆；删除回收，重建整书不继承；不参与扫描，不导出。

## 接口与代码映射

| 入口/符号 | 位置 | 职责 |
|---|---|---|
| `listHistory` | `src/host/modules/notes/files/store.ts:listHistory` | 列快照（最多10） |
| `readHistory` | `src/host/modules/notes/files/store.ts:readHistory` | 读快照正文 |
| `restoreHistory` | `src/host/modules/notes/files/store.ts:restoreHistory` | 快照当前后原子恢复 |
| `removeHistory` / `clearHistory` | `src/host/modules/notes/files/store.ts:removeHistory`；`src/host/modules/notes/files/store.ts:clearHistory` | 删单条/清空 |
| `handleNoteFiles` | `src/host/modules/notes/note-file-handlers.ts:handleNoteFiles` | `history`/`restore`/`historyRemove`/`historyClear` RPC |
| `useLongNotes` | `src/client/modules/notes/use-long-notes.ts:useLongNotes` | 历史展开/加载/恢复与错误 |
| `LongNotes` | `src/client/modules/notes/LongNotesView.ts:LongNotes` | 历史按钮/版本列表/恢复确认 |

## 约束与失败行为

历史 id 只接受 `<数字>-<十六进制>.md`，路径限对应目录。笔记不存在 `note-not-found`，快照不存在 `history-not-found`，非法 id `invalid-history`；`.doc`/快照非法或非 ENOENT 读取报 `invalid-note`，不删历史。恢复/删除/清空仅用户触发且只处理当前笔记，不改正文。`maxHistory` 默认10；快照时间戳单调递增，同毫秒按写入顺序；历史响应校验序号与当前笔记 id，切换后旧响应不覆盖。恢复写快照原始字节，`updated` 随快照；当前内容先入历史。恢复与写入共用按书串行队列；并发恢复按序串行。

## 验收与测试

- 正常（`note_history_list_read_restore`）（`note_history_remove_and_clear`）（`note_history_cleared_when_note_removed`）。
- 边界（`note_history_rejects_invalid_id_and_missing_note`）（`note_history_respects_max_history`）（`note_history_same_millisecond_keeps_write_order`）（`history_request_is_ignored_after_switching_notes`）（`note_history_concurrent_restore_is_serialized`）（`note_history_book_note_isolated_after_recreate`）（`note_history_bound_read_errors_propagate`）（`note_history_invalid_doc_marker_blocks_history_and_keeps_dir`）（`note_history_writes_doc_marker_atomically`）（`note_file_doc_read_failure_recovery_keeps_history_and_doc_id`）（`note_file_snapshot_read_failure_keeps_history_and_recovers`）（`note_history_doc_atomic_write_failure_keeps_original_doc`）（`note_file_legacy_history_rejects_same_id_new_note`）。
